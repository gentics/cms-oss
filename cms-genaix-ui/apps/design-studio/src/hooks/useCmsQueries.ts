import { useQuery } from '@tanstack/react-query';

import { listCmsNodes } from '@shared/services/cmsApiService/cmsApiService';

/** Query keys of the CMS server state the Studio reads itself. */
export const cmsKeys = {
    masterNodes: () => ['cms', 'master-nodes'] as const,
};

/**
 * The CMS master nodes the user can see (`listCmsNodes` without the channels, which inherit their master's templates),
 * in the CMS's order; they rarely change, so 5 minutes fresh. A notification once loading them has failed for good.
 */
export function useCmsMasterNodes() {
    return useQuery({
        queryKey: cmsKeys.masterNodes(),
        queryFn: async () => (await listCmsNodes()).filter((node) => node.type !== 'channel'),
        staleTime: 5 * 60 * 1000,
        meta: { errorMessageKey: 'studio.nodes.loadFailed' },
    });
}
