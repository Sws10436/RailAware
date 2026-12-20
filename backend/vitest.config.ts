
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 15000,

    env: {
      NODE_ENV: 'test',

      DYNAMODB_MODE: 'local-file',
      DYNAMODB_ENDPOINT: '',
      DYNAMODB_TABLE_NAME: 'FogModeTest',

      AWS_EVENT_BUS_MODE: 'local',
      SNS_MODE: 'local',

      OTP_PROVIDER_MODE: 'mock',
      ALLOW_DEV_OTP_HINT: 'true',

      TRAIN_PROVIDER_MODE: 'mock',
      TRAIN_API_BASE_URL: '',
      TRAIN_API_KEY: '',

      ML_PROVIDER_MODE: 'mock',
      ML_SERVICE_URL: '',
      ML_SERVICE_API_KEY: '',

      SUPABASE_ENABLED: 'false',
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',

      GOOGLE_MAPS_API_KEY: '',

      JWT_SECRET: 'fogmode-isolated-test-jwt-secret',
      OTP_HMAC_SECRET: 'fogmode-isolated-test-otp-secret',
    },
  },
});
