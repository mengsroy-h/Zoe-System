import type { EncryptedSecret } from './crypto';

export type PalmAccount = { siteCode?: string | undefined; siteName?: string };

export type LookupConfig = {
    enabled?: boolean;
    fastMode?: boolean;
    url: string;
    urlKeyEnc?: EncryptedSecret | null | undefined;
    headerName?: string;
    headerValueEnc?: EncryptedSecret | null;
    phoneField?: string;
    codField?: string;
    dodField?: string;
    shop?: string;
    palmTokenEnc?: EncryptedSecret | null;
    palmRefreshTokenEnc?: EncryptedSecret | null;
    palmExpiresAt?: number;
    palmAccount?: PalmAccount;
    palmLoginAt?: number;
    palmShared?: boolean;
};

export type MaybeLookupConfig = Partial<LookupConfig> | null | undefined;

export type LookupReplyBody = { code?: string; reason?: string; message?: string; success?: boolean; barcode?: string; stage?: string; requestId?: string; [key: string]: unknown };
export type LookupReply = { res?: { status?: number; ok?: boolean } | null; body?: LookupReplyBody | null };
