export type Fields = { readonly [field: string]: unknown };

const NO_FIELDS: Fields = Object.freeze({});

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasFields(value: unknown): value is Fields {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
}

export function fieldsOf(value: unknown): Fields {
    return hasFields(value) ? value : NO_FIELDS;
}

export function failureOf(error: unknown): Fields {
    return fieldsOf(error);
}

export function failureText(error: unknown): string {
    const { message } = failureOf(error);
    return typeof message === 'string' ? message : '';
}

export function must<T>(value: T, what: string): NonNullable<T> {
    if (value === null || value === undefined) throw new TypeError(what + ' is missing');
    return value;
}
