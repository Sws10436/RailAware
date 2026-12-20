import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

export interface IOtpProvider {
  readonly mode: 'mock' | 'sns';
  sendOtp(e164Mobile: string, otpCode: string, expiresInSeconds: number): Promise<{ providerMessageId: string; devPreviewOtp?: string }>;
}

class MockOtpProvider implements IOtpProvider {
  readonly mode = 'mock' as const;

  async sendOtp(
    e164Mobile: string,
    otpCode: string,
    expiresInSeconds: number,
  ): Promise<{ providerMessageId: string; devPreviewOtp?: string }> {
    logger.info('[DEV MOCK OTP PROVIDER] OTP generated for local testing (NOT production SMS)', {
      mobile: e164Mobile,
      expiresInSeconds,
    });
    if (!env.isProduction && !env.isTest && !env.isProtectedDemo) {
      console.log(`\n[DEV MOCK OTP] Mobile: ${e164Mobile} | Code: ${otpCode} (valid ${expiresInSeconds}s)\n`);
    }
    return {
      providerMessageId: `mock-otp-${Date.now()}`,
      ...(env.allowDevOtpHint ? { devPreviewOtp: otpCode } : {}),
    };
  }
}

class AwsSnsOtpProvider implements IOtpProvider {
  readonly mode = 'sns' as const;
  private readonly client = new SNSClient({ region: env.awsRegion });

  async sendOtp(
    e164Mobile: string,
    otpCode: string,
    expiresInSeconds: number,
  ): Promise<{ providerMessageId: string; devPreviewOtp?: string }> {
    const mins = Math.ceil(expiresInSeconds / 60);
    const res = await this.client.send(
      new PublishCommand({
        PhoneNumber: e164Mobile,
        Message: `Your Fog Mode verification code is ${otpCode}. Valid for ${mins} minutes. Do not share this code.`,
        MessageAttributes: {
          'AWS.SNS.SMS.SMSType': { DataType: 'String', StringValue: 'Transactional' },
        },
      }),
    );
    return { providerMessageId: res.MessageId || `sns-${Date.now()}` };
  }
}

export const otpProvider: IOtpProvider =
  env.otpProviderMode === 'sns' ? new AwsSnsOtpProvider() : new MockOtpProvider();
