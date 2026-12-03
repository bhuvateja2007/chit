import {useCallback} from 'react';

export function useRpc<TReq = Record<string, unknown>, TRes = void>(
  _methodName: string,
): [(req: TReq) => Promise<TRes>] {
  const invoke = useCallback(async (_req: TReq): Promise<TRes> => {
    return undefined as unknown as TRes;
  }, []);
  return [invoke];
}
