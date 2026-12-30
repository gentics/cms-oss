import { useQuery } from '@tanstack/react-query';

import { genaixRetry, genaixRetryDelay, getMe } from '@shared/services/apiService/apiService';

/** Query keys of the GenAIx server state the Studio reads itself. */
export const genaixKeys = {
    me: () => ['genaix', 'me'] as const,
};

/** GET /me: identity and capabilities; retries only what is worth retrying, honouring `Retry-After`. */
export function useMe() {
    return useQuery({ queryKey: genaixKeys.me(), queryFn: getMe, retry: genaixRetry, retryDelay: genaixRetryDelay });
}
