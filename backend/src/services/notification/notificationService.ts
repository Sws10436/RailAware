import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env';
import { RISK_SEVERITY_ORDER } from '../../integrations/ml-provider/mlContracts';
import { notificationRepository } from '../../repositories/notificationRepository';
import { userRepository } from '../../repositories/userRepository';
import { AppNotification, NotificationType, RiskLevel } from '../../types/domain';
import { logger } from '../../utils/logger';

const snsClient = env.snsMode === 'aws' ? new SNSClient({ region: env.awsRegion }) : null;

export interface DispatchAlertPayload {
  userId: string;
  journeyId: string;
  connectionId?: string;
  notificationType: NotificationType;
  title: string;
  message: string;
  relatedTrain?: string;
  relatedConnection?: string;
  riskLevel: RiskLevel;
  recommendedAction: string;
  alternativeSummary?: string;
  dedupKey: string;
}

export const notificationService = {
  async dispatchAlert(payload: DispatchAlertPayload): Promise<AppNotification | null> {
    const acquired = await notificationRepository.acquireDedupLock(
      payload.journeyId,
      payload.dedupKey,
      1800,
    );
    if (!acquired) {
      logger.info('Skipped duplicate notification via dedup lock', {
        journeyId: payload.journeyId,
        dedupKey: payload.dedupKey,
      });
      return null;
    }

    const user = await userRepository.findById(payload.userId);
    if (!user) return null;

    const prefs = user.notificationPreferences;
    if (
      payload.notificationType !== 'JOURNEY_COMPLETED' &&
      payload.notificationType !== 'PLATFORM_CHANGE_DETECTED'
    ) {
      const minSeverity = RISK_SEVERITY_ORDER[prefs.minRiskLevel] ?? 2;
      const currentSeverity = RISK_SEVERITY_ORDER[payload.riskLevel] ?? 1;
      if (currentSeverity < minSeverity) {
        return null;
      }
    }

    if (payload.notificationType === 'PLATFORM_CHANGE_DETECTED' && !prefs.notifyOnPlatformChange) {
      return null;
    }

    const channels: Array<'IN_APP' | 'SNS_SMS'> = [];
    if (prefs.inAppEnabled) channels.push('IN_APP');

    let snsMessageId: string | undefined;
    const shouldSms =
      prefs.smsEnabled && (payload.riskLevel === 'HIGH' || payload.riskLevel === 'CRITICAL');

    if (shouldSms && env.snsMode === 'aws' && snsClient) {
      channels.push('SNS_SMS');
    }

    // Publish event to Amazon SNS topic (or local SNS simulator in dev)
    if (env.snsMode === 'aws' && snsClient) {
      const res = await snsClient.send(
        new PublishCommand({
          TopicArn: env.snsAlertsTopicArn,
          Subject: payload.title,
          Message: JSON.stringify({
            ...payload,
            e164Mobile: user.e164Mobile,
          }),
          MessageAttributes: {
            riskLevel: { DataType: 'String', StringValue: payload.riskLevel },
            channel: { DataType: 'String', StringValue: shouldSms ? 'ALL' : 'IN_APP' },
          },
        }),
      );
      snsMessageId = res.MessageId;
    } else {
      snsMessageId = `local-sns-${uuidv4().slice(0, 8)}`;
      logger.info('[LOCAL SNS SIMULATOR] Published journey alert event', {
        topicArn: env.snsAlertsTopicArn,
        type: payload.notificationType,
        riskLevel: payload.riskLevel,
        channels,
      });
    }

    const nowEpoch = Math.floor(Date.now() / 1000);
    const notification: AppNotification = {
      notificationId: uuidv4(),
      userId: payload.userId,
      journeyId: payload.journeyId,
      connectionId: payload.connectionId,
      notificationType: payload.notificationType,
      title: payload.title,
      message: payload.message,
      relatedTrain: payload.relatedTrain,
      relatedConnection: payload.relatedConnection,
      riskLevel: payload.riskLevel,
      recommendedAction: payload.recommendedAction,
      alternativeSummary: payload.alternativeSummary,
      channelsDispatched: channels,
      snsMessageId,
      readStatus: false,
      createdAt: new Date().toISOString(),
      TTL: nowEpoch + 90 * 86400,
    };

    if (prefs.inAppEnabled) {
      await notificationRepository.save(notification);
    }

    return notification;
  },

  async listForUser(userId: string): Promise<AppNotification[]> {
    return notificationRepository.listByUser(userId);
  },

  async markRead(userId: string, notificationId: string): Promise<AppNotification | null> {
    return notificationRepository.markRead(userId, notificationId);
  },

  async markAllRead(userId: string): Promise<number> {
    return notificationRepository.markAllRead(userId);
  },
};
