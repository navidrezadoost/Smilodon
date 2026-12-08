import { resolveConfig } from '@smilodon/data-hub';

const config = resolveConfig({ databaseName: 'my-app-hub', offlinePolicy: 'bounded-offline' });
// config is Readonly<DataHubConfig>; passing a bad value throws ConfigError synchronously.
