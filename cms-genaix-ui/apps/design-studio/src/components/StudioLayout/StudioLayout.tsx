import { Outlet } from '@tanstack/react-router';

import { Topbar } from '@shared/components/Topbar/Topbar';

import styles from './StudioLayout.module.css';

/**
 * The frame of every Studio page: the Workspace's topbar (`Topbar`; the Studio's texts name it "Gentics Design
 * Studio" and its home link "Back to the overview") above the page of the route, which fills the rest of the
 * viewport and scrolls on its own, so the topbar stays in place.
 */
export function StudioLayout() {
    return (
        <div className={styles.layout}>
            <div className={styles.topbar}>
                <Topbar />
            </div>
            <div className={styles.page}>
                <Outlet />
            </div>
        </div>
    );
}
