/* Two registered login sessions. Server contract must be prepared before publishing this client. */
window.VZIP_DEVICE_SESSIONS_ENABLED ??= true;

/* Snapshot RPC bridge stays off until server installation, rollout and recovery UX are verified. */
window.VZIP_SNAPSHOT_REVISION_ENABLED ??= false;

/* 최소 앱 버전 (D4, sync/app-floor.js): 'block' stops payload uploads below the cloud copy's appFloor; 'warn' only
 * shows the banner and syncs as usual — the switch back if blocking ever misfires. */
window.VZIP_APP_FLOOR_MODE ??= 'block';

/* 일지·컨디션 쓰기 (Phase 2 다이어리, T2-03 · D7): false stops every journal and condition save on this app — the face
 * tap, the journal and condition forms, their checklists and deletes. Reading stays: what was written is still shown.
 * Default on. Turning it off is a deploy of this file (no data is changed or removed by turning it off). */
window.VZIP_JOURNAL_WRITES_ENABLED ??= true;
