import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

export type DynamoDBMode = 'local-file' | 'aws';
export type AwsBusMode = 'local' | 'aws';
export type SnsMode = 'local' | 'aws';
export type ProviderMode = 'mock' | 'external';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isProtectedDemo: process.env.DEMO_ACCESS_ENABLED === 'true',
  isTest: process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST),
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',

  jwtSecret: process.env.JWT_SECRET || 'fog-mode-dev-jwt-secret-change-in-prod',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  otpHmacSecret: process.env.OTP_HMAC_SECRET || 'fog-mode-dev-otp-hmac-secret-change-in-prod',
  otpExpirySeconds: Number(process.env.OTP_EXPIRY_SECONDS || 300),
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),
  allowDevOtpHint:
    (
      process.env.NODE_ENV !== 'production' ||
      process.env.DEMO_ACCESS_ENABLED === 'true'
    ) &&
    (process.env.ALLOW_DEV_OTP_HINT ?? 'true') === 'true',

  dynamoDbMode: (process.env.DYNAMODB_MODE || 'local-file') as DynamoDBMode,
  dynamoDbTableName: process.env.DYNAMODB_TABLE_NAME || 'FogModeMain',
  dynamoDbEndpoint: process.env.DYNAMODB_ENDPOINT || undefined,
  dynamoDbLocalFilePath:
    process.env.DYNAMODB_LOCAL_FILE_PATH ||
    path.resolve(process.cwd(), 'data', 'dynamodb-local.json'),
  awsRegion: process.env.AWS_REGION || 'ap-south-1',

  eventBusMode: (process.env.AWS_EVENT_BUS_MODE || 'local') as AwsBusMode,
  eventBridgeBusName: process.env.EVENTBRIDGE_BUS_NAME || 'FogModeEventBus',

  snsMode: (process.env.SNS_MODE || 'local') as SnsMode,
  snsAlertsTopicArn:
    process.env.SNS_ALERTS_TOPIC_ARN ||
    'arn:aws:sns:ap-south-1:123456789012:FogModeAlertsTopic',

  otpProviderMode: (process.env.OTP_PROVIDER_MODE || 'mock') as 'mock' | 'sns',
  trainProviderMode: (process.env.TRAIN_PROVIDER_MODE || 'mock') as ProviderMode,
  trainApiBaseUrl: process.env.TRAIN_API_BASE_URL || '',
  trainApiKey: process.env.TRAIN_API_KEY || '',

  mlProviderMode: (process.env.ML_PROVIDER_MODE || 'mock') as ProviderMode,
  mlServiceUrl: process.env.ML_SERVICE_URL || '',
  mlServiceApiKey: process.env.ML_SERVICE_API_KEY || '',

  supabaseEnabled: (process.env.SUPABASE_ENABLED ?? 'false') === 'true',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseTrainTable: process.env.SUPABASE_TRAIN_TABLE || 'Train_deets',
  supabaseFallbackTrainTable: process.env.SUPABASE_FALLBACK_TRAIN_TABLE || 'Trains',

  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
  monitoringIntervalMs: Number(process.env.MONITORING_INTERVAL_MS || 120000),
};
