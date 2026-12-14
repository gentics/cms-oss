import {
  ApiResponse,
  ICommonOverlayProps,
  IOverlayExtraCommonProps,
  OverlayButtonDefinition,
} from '../../../types/interfaces';
import DefaultOverlay from '../DefaultOverlay';
import * as overlayUtils from '../../../utils/OverlayUtils';
import { OverlayTypeEnum } from '../../../custom/OverlayTypes';
import { IOverlayFullScreenTextEnum } from '../../../constants/enums/IOverlayFullScreenTextEnum';

interface IRestartErrorOverlayProps extends ICommonOverlayProps {
  /** Offer "Wiederholen" next to "Neu starten". */
  showRetry: boolean;
  closeAble?: boolean;
  onClose?: () => void;
}

/**
 * @returns `true` if the failed request should show the error overlay with
 *   "Neu starten"/"Wiederholen". Not for 404 (e.g. form does not exist), and not
 *   without a response from the server (e.g. FormFlow config missing, expert
 *   search with validation errors): restarting or retrying cannot help there.
 */
export const isRestartableError = (response?: ApiResponse | Error): boolean =>
  response instanceof Error ||
  (response?.responseCode !== undefined && response.responseCode !== 404);

/**
 * Error overlay for a failed request.
 *
 * - "Neu starten" deletes the saved form data and initializes the form again.
 * - "Wiederholen" (if `showRetry`) loads the form again without deleting the saved data.
 */
const RestartErrorOverlay: React.FC<IRestartErrorOverlayProps> = (
  props: IRestartErrorOverlayProps,
) => {
  const t = props.formState.t;
  const additionalProps = props.uiState.overlayState
    .additionalProps as IOverlayExtraCommonProps;
  // If a dialog form is open, the main form is reloaded and its data deleted.
  const mainFormState =
    props.uiState.dialogForm?.mainFormState?.formState ?? props.formState;
  const formId = mainFormState.formid;

  // Passing the form ID resets the whole form state before loading (initForm).
  const reloadForm = () =>
    props.initializeForm(props.uiState, props.formState, undefined, formId);

  const restartForm = async () => {
    // Loading overlay while the saved data is deleted, initForm keeps it until the form is loaded.
    overlayUtils.setOverlay(
      props.uiState,
      props.formState,
      OverlayTypeEnum.FULL_SCREEN_LOADING,
      props.updateState,
      { loadingText: IOverlayFullScreenTextEnum.LoadPage },
    );
    if (!props.uiState.isMockForm) {
      const cancelResponse = await props.restService.cancelFormRequest(mainFormState);
      if (!cancelResponse.success) {
        // Reload anyway: loading the form validates the saved data again.
        console.error(cancelResponse);
      }
    }
    reloadForm();
  };

  const buttonList: OverlayButtonDefinition[] = [
    {
      key: 'restart-error-overlay-restart-btn',
      title: t('form_dialog_portal_error_restart_button'),
      onPress: restartForm,
    },
  ];

  if (props.showRetry) {
    buttonList.push({
      key: 'restart-error-overlay-retry-btn',
      title: t('form_dialog_portal_error_retry_button'),
      onPress: reloadForm,
    });
  }

  return (
    <DefaultOverlay
      {...props}
      title={t('form_dialog_portal_error_title')}
      contentMessages={[t('form_dialog_portal_error_content')]}
      buttonList={buttonList}
      closeAble={props.closeAble}
      onClose={props.onClose}
      debugInfo={additionalProps?.response}
    />
  );
};

export default RestartErrorOverlay;
