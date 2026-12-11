import { useTranslation } from 'react-i18next';

import type { ContextReference } from '@shared/services/apiService/genaix/types';

import { CmsReferenceField, type CmsReferenceType } from '@/components/CmsReferenceField/CmsReferenceField';
import { ImageReferenceField, type ImageReferenceType } from '@/components/ImageReferenceField/ImageReferenceField';

import styles from './ReferencePicker.module.css';

// The types `ImageReferenceField` offers: a CMS image of the session's node, an upload.
const IMAGE_REFERENCE_TYPES: readonly ImageReferenceType[] = ['image', 'session_file'];

// The types `CmsReferenceField` offers: CMS objects found by a search, the session's nodes, templates, languages, and
// the CMS groups and users.
const CMS_REFERENCE_TYPES: readonly CmsReferenceType[] = ['page', 'folder', 'file', 'image', 'node', 'template', 'language', 'group', 'user'];

interface ReferencePickerProps {
    sessionId: string;
    /** The types the question allows: a field's `x-reference-types`, or a choice's `reference_types`. */
    types: readonly string[];
    onChange: (reference: ContextReference | undefined) => void;
    labelledBy: string;
    disabled: boolean;
}

/**
 * The picker for what a question lets the user pick (rc.6): `CmsReferenceField` where a page, folder, file, node,
 * template, language, group or user may be named (an image then among the CMS objects), `ImageReferenceField` where only an image
 * or an upload may, and a line saying so where the UI offers none of the types (rc.6 rules out a text input). The
 * contract takes one reference of any listed type, so offering some of them is enough.
 */
export function ReferencePicker({ sessionId, types, onChange, labelledBy, disabled }: ReferencePickerProps) {
    const { t } = useTranslation();
    const cmsTypes = CMS_REFERENCE_TYPES.filter((type) => types.includes(type));
    const imageTypes = IMAGE_REFERENCE_TYPES.filter((type) => types.includes(type));

    if (cmsTypes.some((type) => type !== 'image')) {
        return <CmsReferenceField sessionId={sessionId} types={cmsTypes} onChange={onChange} labelledBy={labelledBy} disabled={disabled} />;
    }

    if (imageTypes.length > 0) {
        return <ImageReferenceField sessionId={sessionId} types={imageTypes} onChange={onChange} labelledBy={labelledBy} disabled={disabled} />;
    }

    return <p className={styles.note} role="note" aria-labelledby={labelledBy}>{t('chat.interaction.referenceUnsupported')}</p>;
}
