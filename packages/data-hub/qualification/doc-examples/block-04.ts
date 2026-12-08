import { resolveConfig, ConfigError } from '@smilodon/data-hub';

try {
  resolveConfig({ maxQueuedChunks: 0 }); // invalid: must be positive
} catch (e) {
  if (e instanceof ConfigError) console.error(e.code, e.details?.field); // 'CONFIG_INVALID', 'maxQueuedChunks'
}
