/** 成功（ok: true）か失敗（ok: false）のどちらかを返す型。例外を投げずに、呼び出し側へ失敗を確実に渡すために使う。 */
export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });
