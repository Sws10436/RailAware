import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env';
import { otpProvider } from '../../integrations/otp-provider/otpProvider';
import { defaultNotificationPrefs, userRepository } from '../../repositories/userRepository';
import { NotificationPreferences, User } from '../../types/domain';
import {
  badRequest,
  conflict,
  notFound,
  tooManyRequests,
  unauthorized,
} from '../../utils/errors';

export function normalizeMobile(countryCode: string, mobileNumber: string): {
  countryCode: string;
  mobileNumber: string;
  e164Mobile: string;
} {
  const cc = countryCode.startsWith('+') ? countryCode.trim() : `+${countryCode.trim()}`;
  const digits = mobileNumber.replace(/\D/g, '');
  if (!/^\+\d{1,4}$/.test(cc)) {
    throw badRequest('Invalid country code format', 'INVALID_COUNTRY_CODE');
  }
  if (!/^\d{7,14}$/.test(digits)) {
    throw badRequest('Invalid mobile number format', 'INVALID_MOBILE_NUMBER');
  }
  if (
    env.isProtectedDemo &&
    (cc !== '+1' || !/^20255501\d{2}$/.test(digits))
  ) {
    throw badRequest(
      'Demo only: use country code +1 and a fictional number from 2025550100 to 2025550199. Do not enter real mobile numbers.',
      'DEMO_NUMBER_REQUIRED'
    );
  }

  return {
    countryCode: cc,
    mobileNumber: digits,
    e164Mobile: `${cc}${digits}`,
  };
}

function hashOtp(e164Mobile: string, otpCode: string): string {
  return crypto
    .createHmac('sha256', env.otpHmacSecret)
    .update(`${e164Mobile}:${otpCode}`)
    .digest('hex');
}

function generateSixDigitOtp(): string {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

function signAccessToken(user: User): string {
  return jwt.sign(
    {
      sub: user.userId,
      e164Mobile: user.e164Mobile,
    },
    env.jwtSecret,
    { algorithm: 'HS256', expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] },
  );
}

export function verifyAccessToken(token: string): { userId: string; e164Mobile: string } {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
    }) as { sub: string; e164Mobile: string };

    if (
      typeof decoded.sub !== 'string' ||
      !decoded.sub ||
      typeof decoded.e164Mobile !== 'string' ||
      !decoded.e164Mobile
    ) {
      throw new Error('Invalid token claims');
    }
    return { userId: decoded.sub, e164Mobile: decoded.e164Mobile };
  } catch {
    throw unauthorized('Invalid or expired session token', 'INVALID_TOKEN');
  }
}

export const authService = {
  async sendOtp(params: {
    countryCode: string;
    mobileNumber: string;
    purpose?: 'LOGIN' | 'REGISTER';
  }): Promise<{
    accountExists: boolean;
    purpose: 'LOGIN' | 'REGISTER';
    expiresInSeconds: number;
    providerMode: 'mock' | 'sns';
    devPreviewOtp?: string;
    message: string;
  }> {
    const { e164Mobile } = normalizeMobile(params.countryCode, params.mobileNumber);
    const existingUser = await userRepository.findByMobile(e164Mobile);
    const purpose = params.purpose ?? (existingUser ? 'LOGIN' : 'REGISTER');

    if (purpose === 'LOGIN' && !existingUser) {
      return {
        accountExists: false,
        purpose: 'REGISTER',
        expiresInSeconds: 0,
        providerMode: otpProvider.mode,
        message: 'No account found for this mobile number. Please complete registration.',
      };
    }

    if (purpose === 'REGISTER' && existingUser) {
      throw conflict('An account already exists for this mobile number. Please log in.', 'MOBILE_EXISTS');
    }

    const existingChallenge = await userRepository.getOtpChallenge(e164Mobile);
    if (existingChallenge) {
      const elapsedSec = (Date.now() - new Date(existingChallenge.lastSentAt).getTime()) / 1000;
      if (elapsedSec < 15 && !env.isTest) {
        throw tooManyRequests('Please wait before requesting another OTP.', 'OTP_RESEND_COOLDOWN');
      }
      if (existingChallenge.sendCountWindow >= 5 && elapsedSec < 900) {
        throw tooManyRequests('Too many OTP requests. Try again later.', 'OTP_RATE_LIMIT');
      }
    }

    const otpCode = generateSixDigitOtp();
    const nowEpoch = Math.floor(Date.now() / 1000);
    const expiresAtEpoch = nowEpoch + env.otpExpirySeconds;

    await userRepository.saveOtpChallenge({
      e164Mobile,
      otpHash: hashOtp(e164Mobile, otpCode),
      purpose,
      expiresAtEpoch,
      attempts: 0,
      maxAttempts: env.otpMaxAttempts,
      lastSentAt: new Date().toISOString(),
      sendCountWindow: (existingChallenge?.sendCountWindow ?? 0) + 1,
      TTL: expiresAtEpoch + 60,
    });

    const delivery = await otpProvider.sendOtp(e164Mobile, otpCode, env.otpExpirySeconds);

    return {
      accountExists: Boolean(existingUser),
      purpose,
      expiresInSeconds: env.otpExpirySeconds,
      providerMode: otpProvider.mode,
      ...(delivery.devPreviewOtp ? { devPreviewOtp: delivery.devPreviewOtp } : {}),
      message:
        otpProvider.mode === 'mock'
          ? 'Development mock OTP generated (check server console or dev preview).'
          : 'Verification code sent to your mobile number.',
    };
  },

  async verifyOtpAndLogin(params: {
    countryCode: string;
    mobileNumber: string;
    otpCode: string;
  }): Promise<{ token: string; user: User }> {
    const { e164Mobile } = normalizeMobile(params.countryCode, params.mobileNumber);
    const user = await userRepository.findByMobile(e164Mobile);
    if (!user) {
      throw notFound('Account does not exist. Please register first.', 'ACCOUNT_NOT_FOUND');
    }

    await this.consumeAndVerifyChallenge(e164Mobile, params.otpCode);
    const token = signAccessToken(user);
    return { token, user };
  },

  async registerWithOtp(params: {
    fullName: string;
    countryCode: string;
    mobileNumber: string;
    otpCode: string;
  }): Promise<{ token: string; user: User }> {
    const cleanName = params.fullName.trim();
    if (cleanName.length < 2) {
      throw badRequest('Full name must be at least 2 characters', 'INVALID_NAME');
    }

    const { countryCode, mobileNumber, e164Mobile } = normalizeMobile(
      params.countryCode,
      params.mobileNumber,
    );
    const existing = await userRepository.findByMobile(e164Mobile);
    if (existing) {
      throw conflict('Mobile number is already registered', 'MOBILE_EXISTS');
    }

    await this.consumeAndVerifyChallenge(e164Mobile, params.otpCode);

    const now = new Date().toISOString();
    const user: User = {
      userId: uuidv4(),
      fullName: cleanName,
      mobileNumber,
      countryCode,
      e164Mobile,
      accountStatus: 'ACTIVE',
      notificationPreferences: { ...defaultNotificationPrefs },
      createdAt: now,
      updatedAt: now,
    };

    await userRepository.createUser(user);
    const token = signAccessToken(user);
    return { token, user };
  },

  async consumeAndVerifyChallenge(e164Mobile: string, otpCode: string): Promise<void> {
    const challenge = await userRepository.getOtpChallenge(e164Mobile);
    if (!challenge) {
      throw badRequest('No active OTP challenge found. Please request a new OTP.', 'OTP_MISSING');
    }
    const nowEpoch = Math.floor(Date.now() / 1000);
    if (nowEpoch > challenge.expiresAtEpoch) {
      await userRepository.deleteOtpChallenge(e164Mobile);
      throw badRequest('OTP has expired. Please request a new code.', 'OTP_EXPIRED');
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      throw tooManyRequests('Maximum OTP verification attempts exceeded.', 'OTP_MAX_ATTEMPTS');
    }

    const expectedHash = hashOtp(e164Mobile, otpCode.trim());
    const matches = crypto.timingSafeEqual(
      Buffer.from(expectedHash, 'hex'),
      Buffer.from(challenge.otpHash, 'hex'),
    );

    if (!matches) {
      await userRepository.saveOtpChallenge({
        ...challenge,
        attempts: challenge.attempts + 1,
      });
      throw unauthorized('Invalid OTP code.', 'OTP_INVALID');
    }

    await userRepository.deleteOtpChallenge(e164Mobile);
  },

  async getProfile(userId: string): Promise<User> {
    const user = await userRepository.findById(userId);
    if (!user) throw notFound('User not found', 'USER_NOT_FOUND');
    return user;
  },

  async updateProfile(
    userId: string,
    updates: { fullName?: string; notificationPreferences?: Partial<NotificationPreferences> },
  ): Promise<User> {
    const existing = await this.getProfile(userId);
    const nextPrefs: NotificationPreferences = {
      ...existing.notificationPreferences,
      ...(updates.notificationPreferences || {}),
    };
    const updated = await userRepository.updateUser(userId, {
      ...(updates.fullName ? { fullName: updates.fullName.trim() } : {}),
      notificationPreferences: nextPrefs,
    });
    if (!updated) throw notFound('User not found', 'USER_NOT_FOUND');
    return updated;
  },
};
