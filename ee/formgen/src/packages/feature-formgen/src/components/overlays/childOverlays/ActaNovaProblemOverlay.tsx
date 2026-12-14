import {
  ApiResponse,
  ICommonOverlayProps,
  IOverlayExtraCommonProps,
} from '../../../types/interfaces';
import RestartErrorOverlay from './RestartErrorOverlay';
import * as formEventsUtils from '../../../utils/FormEventsUtils';
import {
  getActaNovaProblemType,
  isRestartOnlyProblem,
} from '../../../utils/ActaNovaProblemUtils';

/**
 * Shown when ActaNova answered with a problem type (`urn:dialog-portal:error:...`).
 *
 * - "Wiederholen" is only offered when retrying may help (internal-error and unknown types).
 * - Closing leaves the form (as the load error overlay does), the saved data is kept.
 *   So the user is not trapped when the same problem occurs again after a restart.
 */
const ActaNovaProblemOverlay: React.FC<ICommonOverlayProps> = (
  props: ICommonOverlayProps,
) => {
  const additionalProps = props.uiState.overlayState
    .additionalProps as IOverlayExtraCommonProps;
  const response = additionalProps?.response as ApiResponse | undefined;
  const mainFormState =
    props.uiState.dialogForm?.mainFormState?.formState ?? props.formState;

  return (
    <RestartErrorOverlay
      {...props}
      showRetry={!isRestartOnlyProblem(getActaNovaProblemType(response))}
      closeAble={true}
      onClose={() => formEventsUtils.cancelRedirect(props.uiState, mainFormState.returnUrl)}
    />
  );
};

export default ActaNovaProblemOverlay;
