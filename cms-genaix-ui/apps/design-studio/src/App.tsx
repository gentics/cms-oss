import { RouterProvider } from '@tanstack/react-router';

import { ErrorNotifications } from '@shared/components/ErrorNotifications/ErrorNotifications';
import { LoginGate } from '@shared/components/LoginGate/LoginGate';
import { useCmsUiLanguage, useCmsUser } from '@shared/hooks/useCmsAuth';

import { router } from '@/router';

import './i18n';

function App() {
    // Once logged in, the Studio takes the user's language from the CMS session, like the Workspace.
    useCmsUiLanguage(Boolean(useCmsUser({ refetchOnMount: false }).data));

    return (
        <>
            <LoginGate>
                {/* TEMPORARY, for testing only: the access check (`DesignAccessGate`) is off. Put it back around the router before committing. */}
                <RouterProvider router={router} />
            </LoginGate>

            <ErrorNotifications />
        </>
    );
}

export default App;
