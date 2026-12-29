export const SB_RPC_TIMEOUT_MS = 20000;

export const SB_SERVER_SAMPLE_MAX_RTT_MS = SB_RPC_TIMEOUT_MS;

export const SB_TX_MAX_RETRIES = 25;

export const SB_RETRY_STEPS_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export const SB_POLL_REALTIME_MS = 300000;

export const SB_POLL_FALLBACK_MS = 30000;

export const SB_PULL_PAGE = 2000;

export const SB_PULL_MAX_RESTARTS = 2;

export const SB_OPS_PER_WRITE = 500;

export const SB_OP_REPLAY_SAFE_MS = 24 * 60 * 60 * 1000;

export const SB_WRITE_LOCK_PREFIX = 'zoew-sb-write:';
