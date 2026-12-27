import { defaultConfig } from '../config/default';
import { AppConfigSchema } from '../config/schema';
import { logger } from '../util/logger';

export const legacyPort = parseInt(process.env.PORT || '3200', 10);
try {
  AppConfigSchema.parse({
    ...defaultConfig,
    server: { ...defaultConfig.server, port: legacyPort },
  });
} catch (error) {
  logger.error('[ConfigManager] Configuration validation failed:', error);
  process.exit(1);
}
