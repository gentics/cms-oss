import {
  ICommonOverlayProps,
  IOverlayExtraCommonProps,
} from '../../../types/interfaces';
import DefaultOverlay from '../DefaultOverlay';
import RestartErrorOverlay, { isRestartableError } from './RestartErrorOverlay';


const LoadOverlayWithoutOnClose: React.FC<ICommonOverlayProps> = (
  props: ICommonOverlayProps,
) => {
  const t = props.formState.t;
  const extraProps: IOverlayExtraCommonProps = props.uiState.overlayState
    .additionalProps as IOverlayExtraCommonProps;
  if (isRestartableError(extraProps?.response)) {
    return <RestartErrorOverlay {...props} showRetry={true} closeAble={true} />;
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
      debugInfo={extraProps ? extraProps.response : undefined}
    />
  );
};

export default LoadOverlayWithoutOnClose;
