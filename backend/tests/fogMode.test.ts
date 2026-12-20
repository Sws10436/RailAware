import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { dynamoStore } from '../src/integrations/aws/dynamoClient';
import { clearAllDevTrainSimulations } from '../src/integrations/train-provider/trainProvider';

const app = createApp();

async function registerAndLogin(fullName: string, mobileNumber: string, countryCode = '+91') {
  const sendRes = await request(app)
    .post('/api/auth/send-otp')
    .send({ countryCode, mobileNumber, purpose: 'REGISTER' });
  expect(sendRes.status).toBe(200);
  const otp = sendRes.body.data.devPreviewOtp;
  expect(otp).toHaveLength(6);

  const regRes = await request(app)
    .post('/api/auth/register')
    .send({ fullName, countryCode, mobileNumber, otpCode: otp });
  expect(regRes.status).toBe(201);
  return {
    token: regRes.body.data.token as string,
    user: regRes.body.data.user,
  };
}

describe('Fog Mode Full-Stack Backend API & Event Pipeline', () => {
  beforeEach(async () => {
    await dynamoStore.clearAllForTests?.();
    clearAllDevTrainSimulations();
  });

  it('handles Uber-like OTP registration, login, duplicate prevention, and invalid OTP rejection', async () => {
    // Login check before registration returns accountExists=false
    const checkRes = await request(app)
      .post('/api/auth/send-otp')
      .send({ countryCode: '+91', mobileNumber: '9998887771', purpose: 'LOGIN' });
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.data.accountExists).toBe(false);
    expect(checkRes.body.data.purpose).toBe('REGISTER');

    // Register
    const { token, user } = await registerAndLogin('Priya Nair', '9998887771');
    expect(user.e164Mobile).toBe('+919998887771');

    // Duplicate registration rejected
    const dupOtp = await request(app)
      .post('/api/auth/send-otp')
      .send({ countryCode: '+91', mobileNumber: '9998887771', purpose: 'REGISTER' });
    expect(dupOtp.status).toBe(409);

    // Profile fetch & logout
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.fullName).toBe('Priya Nair');

    // Login flow
    const loginOtpRes = await request(app)
      .post('/api/auth/send-otp')
      .send({ countryCode: '+91', mobileNumber: '9998887771', purpose: 'LOGIN' });
    expect(loginOtpRes.status).toBe(200);
    expect(loginOtpRes.body.data.accountExists).toBe(true);

    // Wrong OTP rejected
    const wrongVerify = await request(app)
      .post('/api/auth/verify-otp')
      .send({ countryCode: '+91', mobileNumber: '9998887771', otpCode: '000000' });
    expect(wrongVerify.status).toBe(401);

    // Correct OTP succeeds
    const okVerify = await request(app)
      .post('/api/auth/verify-otp')
      .send({
        countryCode: '+91',
        mobileNumber: '9998887771',
        otpCode: loginOtpRes.body.data.devPreviewOtp,
      });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.token).toBeTruthy();

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${okVerify.body.data.token}`);
    expect(logoutRes.status).toBe(200);
  });

  it('validates multi-leg journeys (min 2 legs, chronology, 3+ legs) and prevents cross-user access', async () => {
    const userA = await registerAndLogin('User A', '9111111111');
    const userB = await registerAndLogin('User B', '9222222222');
    const today = new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10);

    // Single leg rejected
    const oneLeg = await request(app)
      .post('/api/journeys')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        journeyDate: today,
        legs: [
          {
            trainNumber: '12621',
            trainName: 'Tamil Nadu Express',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
          },
        ],
      });
    expect(oneLeg.status).toBe(400);

    // Create 3-leg journey
    const createRes = await request(app)
      .post('/api/journeys')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        journeyDate: today,
        activateImmediately: true,
        legs: [
          {
            trainNumber: '12621',
            trainName: 'Tamil Nadu Express',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
            platform: '4',
          },
          {
            trainNumber: '12728',
            trainName: 'Godavari Express',
            boardingStationCode: 'BZA',
            boardingStationName: 'Vijayawada Junction',
            destinationStationCode: 'RJY',
            destinationStationName: 'Rajahmundry',
            boardingDate: today,
            scheduledDeparture: `${today}T11:35:00+05:30`,
            scheduledArrival: `${today}T13:45:00+05:30`,
            platform: '3',
          },
          {
            trainNumber: '12704',
            trainName: 'Falaknuma Express',
            boardingStationCode: 'RJY',
            boardingStationName: 'Rajahmundry',
            destinationStationCode: 'VSKP',
            destinationStationName: 'Visakhapatnam Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T15:30:00+05:30`,
            scheduledArrival: `${today}T19:10:00+05:30`,
            platform: '2',
          },
        ],
      });

    expect(createRes.status).toBe(201);
    const agg = createRes.body.data;
    expect(agg.legs).toHaveLength(3);
    expect(agg.connections).toHaveLength(2);
    expect(agg.journey.overallRisk).toBe('LOW');
    expect(agg.predictions[0].isMockPrediction).toBe(true);
    expect(agg.predictions[0].predictionSource).toBe('MOCK_ML_PLACEHOLDER');

    // User B cannot access User A's journey or location
    const forbiddenJourney = await request(app)
      .get(`/api/journeys/${agg.journey.journeyId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(forbiddenJourney.status).toBe(403);

    const forbiddenLoc = await request(app)
      .get(`/api/location/${agg.journey.journeyId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(forbiddenLoc.status).toBe(403);
  });

  it('triggers HIGH/CRITICAL risk assessment, alternatives, alerts with dedup, platform change, and UNKNOWN on stale data', async () => {
    const user = await registerAndLogin('Vikram Rao', '9333333333');
    const today = '2026-12-21';

    const createRes = await request(app)
      .post('/api/journeys')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        journeyDate: today,
        activateImmediately: true,
        legs: [
          {
            trainNumber: '12621',
            trainName: 'Tamil Nadu Express',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
            platform: '4',
          },
          {
            trainNumber: '12728',
            trainName: 'Godavari Express',
            boardingStationCode: 'BZA',
            boardingStationName: 'Vijayawada Junction',
            destinationStationCode: 'VSKP',
            destinationStationName: 'Visakhapatnam Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T11:35:00+05:30`,
            scheduledArrival: `${today}T17:15:00+05:30`,
            platform: '3',
          },
        ],
      });

    const journeyId = createRes.body.data.journey.journeyId;

    // 1. Update passenger GPS location
    const locRes = await request(app)
      .post('/api/location/update')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        journeyId,
        latitude: 15.8,
        longitude: 80.2,
        accuracyMeters: 25,
        source: 'BROWSER_GPS',
      });
    expect(locRes.status).toBe(200);
    expect(locRes.body.data.remainingDistanceKm).toBeGreaterThan(0);

    // 2. Simulate 55-minute delay + platform change on Leg 1 -> triggers HIGH/CRITICAL risk + alternatives + notifications
    const simRes = await request(app)
      .post(`/api/monitoring/${journeyId}/simulate`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        trainNumber: '12621',
        boardingDate: today,
        delayMinutes: 55,
        status: 'DELAYED',
        platform: '9',
      });

    expect(simRes.status).toBe(200);
    expect(['HIGH', 'CRITICAL']).toContain(simRes.body.data.journey.overallRisk);
    expect(simRes.body.data.alternatives.length).toBeGreaterThan(0);
    expect(
      simRes.body.data.alternatives.some(
        (a: { alternativeType: string }) => a.alternativeType === 'ALTERNATIVE_TRAIN',
      ),
    ).toBe(true);

    // Notifications generated (deduped on repeat refresh)
    const notifRes1 = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    expect(notifRes1.status).toBe(200);
    const count1 = notifRes1.body.data.length;
    expect(count1).toBeGreaterThanOrEqual(2); // Delay/High-Critical + Platform change

    await request(app)
      .post(`/api/monitoring/${journeyId}/refresh`)
      .set('Authorization', `Bearer ${user.token}`);
    const notifRes2 = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    expect(notifRes2.body.data.length).toBe(count1);

    // 3. Simulate stale train telemetry -> risk must become UNKNOWN (never falsely safe)
    const staleRes = await request(app)
      .post(`/api/monitoring/${journeyId}/simulate`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        trainNumber: '12621',
        boardingDate: today,
        isStale: true,
        status: 'STALE',
      });
    expect(staleRes.status).toBe(200);
    expect(staleRes.body.data.connections[0].riskLevel).toBe('UNKNOWN');
    expect(staleRes.body.data.connections[0].dataFreshnessStatus).toBe('STALE');
  });

  it('computes train details with delay + distance and rejects disconnected train endpoints', async () => {
    const user = await registerAndLogin('Meera Iyer', '9444444444');
    const today = '2026-12-22';

    const searchRes = await request(app).get('/api/trains/search?q=12621');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.length).toBeGreaterThan(0);

    const detailsRes = await request(app).get(
      `/api/trains/12621/details?boarding=MAS&destination=BZA&date=${today}&delayMinutes=45`,
    );
    expect(detailsRes.status).toBe(200);
    const d = detailsRes.body.data;
    expect(d.delayMinutes).toBe(45);
    expect(d.distanceKm).toBeGreaterThan(0);
    expect(d.estimatedDurationMinutes).toBe(d.scheduledDurationMinutes + 45);
    expect(new Date(d.estimatedArrival).getTime() - new Date(d.scheduledArrival).getTime()).toBe(
      45 * 60000,
    );

    // Disconnected trains (Train 1 ends at BZA, Train 2 starts at BPL) -> INVALID_STATION_MISMATCH
    const badConn = await request(app)
      .post('/api/trains/validate-connections')
      .send({
        legs: [
          {
            trainNumber: '12621',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
            delayMinutes: 0,
          },
          {
            trainNumber: '12138',
            boardingStationCode: 'BPL',
            boardingStationName: 'Bhopal Junction',
            destinationStationCode: 'CSMT',
            destinationStationName: 'Mumbai CSMT',
            scheduledDeparture: `${today}T14:40:00+05:30`,
            scheduledArrival: '2026-12-23T07:35:00+05:30',
            delayMinutes: 0,
          },
        ],
      });
    expect(badConn.status).toBe(200);
    expect(badConn.body.data.valid).toBe(false);
    expect(badConn.body.data.connections[0].code).toBe('INVALID_STATION_MISMATCH');

    // Saving single train with allowSingleLeg=true succeeds (Search Trains single-train save)
    const singleTrainSave = await request(app)
      .post('/api/journeys')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        journeyDate: today,
        activateImmediately: true,
        allowSingleLeg: true,
        legs: [
          {
            trainNumber: '12621',
            trainName: 'Tamil Nadu Express',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
            initialDelayMinutes: 20,
            distanceKm: 429,
          },
        ],
      });
    expect(singleTrainSave.status).toBe(201);
    expect(singleTrainSave.body.data.legs[0].distanceKm).toBe(429);
    expect(singleTrainSave.body.data.legs[0].delayMinutes).toBe(20);
    expect(singleTrainSave.body.data.journey.overallRisk).toBe('LOW');

    // Saving disconnected journey must fail with 400
    const badSave = await request(app)
      .post('/api/journeys')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        journeyDate: today,
        legs: [
          {
            trainNumber: '12621',
            trainName: 'Tamil Nadu Express',
            boardingStationCode: 'MAS',
            boardingStationName: 'MGR Chennai Central',
            destinationStationCode: 'BZA',
            destinationStationName: 'Vijayawada Junction',
            boardingDate: today,
            scheduledDeparture: `${today}T04:00:00+05:30`,
            scheduledArrival: `${today}T10:30:00+05:30`,
          },
          {
            trainNumber: '12138',
            trainName: 'Punjab Mail',
            boardingStationCode: 'BPL',
            boardingStationName: 'Bhopal Junction',
            destinationStationCode: 'CSMT',
            destinationStationName: 'Mumbai CSMT',
            boardingDate: today,
            scheduledDeparture: `${today}T14:40:00+05:30`,
            scheduledArrival: '2026-12-23T07:35:00+05:30',
          },
        ],
      });
    expect(badSave.status).toBe(400);
    expect(badSave.body.error.code).toBe('INVALID_STATION_MISMATCH');
  });
});
