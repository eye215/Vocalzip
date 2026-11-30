/* Two registered login sessions. Server contract must be prepared before publishing this client. */
window.VZIP_DEVICE_SESSIONS_ENABLED ??= true;

/* Snapshot RPC bridge stays off until server installation, rollout and recovery UX are verified. */
window.VZIP_SNAPSHOT_REVISION_ENABLED ??= false;

/* 최소 앱 버전 (D4, sync/app-floor.js): 'block' stops payload uploads below the cloud copy's appFloor; 'warn' only
 * shows the banner and syncs as usual — the switch back if blocking ever misfires. */
window.VZIP_APP_FLOOR_MODE ??= 'block';
