import { RouterProvider } from '@tanstack/react-router';

import { ErrorNotifications } from '@shared/components/ErrorNotifications/ErrorNotifications';
import { LoginGate } from '@shared/components/LoginGate/LoginGate';
import { useCmsUiLanguage, useCmsUser } from '@shared/hooks/useCmsAuth';

import { DesignAccessGate } from '@/components/DesignAccessGate/DesignAccessGate';
import { router } from '@/router';

import './i18n';

function App() {
    // Once logged in, the Studio takes the user's language from the CMS session, like the Workspace.
    useCmsUiLanguage(Boolean(useCmsUser({ refetchOnMount: false }).data));

    return (
        <>
            <LoginGate>
                {/* Only for users who may start the design workflow; everyone else sees a notice. */}
                <DesignAccessGate>
                    <RouterProvider router={router} />
                </DesignAccessGate>
            </LoginGate>

            <ErrorNotifications />
        </>
    );
}

export default App;
