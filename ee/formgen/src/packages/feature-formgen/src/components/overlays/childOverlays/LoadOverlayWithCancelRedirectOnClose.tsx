import {
  ICommonOverlayProps,
  IOverlayExtraCommonProps,
} from '../../../types/interfaces';
import DefaultOverlay from '../DefaultOverlay';
import * as formEventsUtils from '../../../utils/FormEventsUtils';
import RestartErrorOverlay, { isRestartableError } from './RestartErrorOverlay';


const LoadOverlayWithCancelRedirectOnClose: React.FC<ICommonOverlayProps> = (
  props: ICommonOverlayProps,
) => {
  const t = props.formState.t;
  const extraProps: IOverlayExtraCommonProps = props.uiState.overlayState
    .additionalProps as IOverlayExtraCommonProps;
  const onClose = () => formEventsUtils.cancelRedirect(props.uiState, props.formState.returnUrl);
  if (isRestartableError(extraProps?.response)) {
    return <RestartErrorOverlay {...props} showRetry={true} closeAble={true} onClose={onClose} />;
  }
  return (
    <DefaultOverlay
      {...props}
      title={t('form_OverlayErrorTitle')}
      contentMessages={[t('form_OverlayErrorContent')]}
      footerMessages={[
        t('form_error_overlay__first_line'),
        t('form_error_overlay__second_line'),
      ]}
      closeAble={true}
      onClose={onClose}
      debugInfo={extraProps ? extraProps.response : undefined}
    />
  );
};

export default LoadOverlayWithCancelRedirectOnClose;
