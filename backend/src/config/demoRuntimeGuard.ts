import { env } from './env';

export function assertSafeRuntime(): void {
  const cloudDemo =
    process.env.DEMO_CLOUD_MODE === 'true';

  if (cloudDemo && !env.isProtectedDemo) {
    throw new Error(
      'Cloud demo requires protected demo safeguards.',
    );
  }

  if (!env.isProtectedDemo) {
    if (
      env.isProduction &&
      env.otpProviderMode === 'mock'
    ) {
      throw new Error(
        'Production mock OTP requires protected demo mode.',
      );
    }

    return;
  }

  const errors: string[] = [];

  function requireCondition(
    condition: boolean,
    message: string,
  ): void {
    if (!condition) {
      errors.push(message);
    }
  }

  const password =
    process.env.DEMO_ACCESS_PASSWORD || '';

  const accessSecret =
    process.env.DEMO_ACCESS_SECRET || '';

  requireCondition(
    env.isProduction && !env.isTest,
    'Demo requires production runtime without test mode.',
  );

  requireCondition(
    password.length >= 24 && password.length <= 256,
    'Demo password must contain 24 to 256 characters.',
  );

  requireCondition(
    /^[a-f0-9]{64,}$/i.test(accessSecret),
    'Demo session secret must be random hexadecimal.',
  );

  requireCondition(
    /^[a-f0-9]{64,}$/i.test(env.jwtSecret),
    'JWT secret must be random hexadecimal.',
  );

  requireCondition(
    /^[a-f0-9]{64,}$/i.test(env.otpHmacSecret),
    'OTP secret must be random hexadecimal.',
  );

  requireCondition(
    new Set([
      password,
      accessSecret,
      env.jwtSecret,
      env.otpHmacSecret,
    ]).size === 4,
    'Authentication secrets must be distinct.',
  );

  requireCondition(
    env.dynamoDbMode === 'aws',
    'Demo requires DynamoDB client mode.',
  );

  requireCondition(
    env.dynamoDbTableName === 'FogModeDemo',
    'Demo must use FogModeDemo.',
  );

  requireCondition(
    env.dynamoDbEndpoint ===
      'http://127.0.0.1:8000',
    'DynamoDB endpoint must be local.',
  );

  requireCondition(
    env.eventBusMode === 'local',
    'Demo event bus must be local.',
  );

  requireCondition(
    env.snsMode === 'local',
    'Demo SNS mode must be local.',
  );

  requireCondition(
    env.otpProviderMode === 'mock',
    'Demo must not send actual SMS.',
  );

  requireCondition(
    env.allowDevOtpHint === true,
    'Demo requires simulated OTP preview.',
  );

  requireCondition(
    env.trainProviderMode === 'mock',
    'Demo railway telemetry must be simulated.',
  );

  requireCondition(
    env.mlProviderMode === 'external',
    'Demo requires the integrated ML service.',
  );

  if (cloudDemo) {
    requireCondition(
      process.env.RENDER === 'true',
      'Cloud demo requires the Render runtime.',
    );

    requireCondition(
      process.env.DEMO_PUBLIC_ACCESS === 'true',
      'Cloud demo requires explicit public access.',
    );

    requireCondition(
      env.mlServiceUrl ===
        'https://fog-mode-ml.onrender.com',
      'Cloud ML endpoint is not approved.',
    );

    requireCondition(
      /^[a-f0-9]{64}$/i.test(env.mlServiceApiKey),
      'Cloud ML authentication key is required.',
    );

    requireCondition(
      ![
        password,
        accessSecret,
        env.jwtSecret,
        env.otpHmacSecret,
      ].includes(env.mlServiceApiKey),
      'Cloud ML key must be distinct from authentication secrets.',
    );
  } else {
    requireCondition(
      env.mlServiceUrl ===
        'http://127.0.0.1:8001',
      'ML service must use its local endpoint.',
    );
  }

  requireCondition(
    !env.supabaseEnabled,
    'Supabase must be disabled in demo.',
  );

  requireCondition(
    !env.googleMapsApiKey,
    'External Maps integration must be disabled.',
  );

  requireCondition(
    process.env.HISTORICAL_CATALOG_ENABLED === 'true',
    'Historical timetable catalog must be enabled.',
  );

  requireCondition(
    process.env.HISTORICAL_SCHEDULE_TABLE ===
      'FogMode_TrainSchedules',
    'Historical timetable table is incorrect.',
  );

  if (cloudDemo) {
    requireCondition(
      Number.isInteger(env.port) &&
        env.port >= 1024 &&
        env.port <= 65535 &&
        env.port !== 8000 &&
        Boolean(process.env.PORT),
      'Cloud backend requires a valid assigned port.',
    );
  } else {
    requireCondition(
      env.port === 4000,
      'Demo backend must use port 4000.',
    );
  }

  requireCondition(
    Number.isFinite(env.monitoringIntervalMs) &&
      env.monitoringIntervalMs >= 60000,
    'Monitoring interval must be at least one minute.',
  );

  requireCondition(
    env.otpExpirySeconds >= 60 &&
      env.otpExpirySeconds <= 300,
    'OTP expiry must be between 60 and 300 seconds.',
  );

  requireCondition(
    Number.isInteger(env.otpMaxAttempts) &&
      env.otpMaxAttempts >= 1 &&
      env.otpMaxAttempts <= 5,
    'OTP attempts must be limited to five.',
  );

  if (errors.length > 0) {
    throw new Error(
      'Unsafe demo runtime configuration:\n- ' +
      errors.join('\n- '),
    );
  }
}