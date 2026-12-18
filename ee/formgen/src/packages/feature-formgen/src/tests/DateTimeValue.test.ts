import moment from 'moment';
import { handleDateChange } from '../components/elements/shared/DateTimeElement/UseDateTimeState';
import * as formEventsUtils from '../utils/FormEventsUtils';

// Only the conversion of the value is tested here, so everything which would pull in react-native is mocked.
jest.mock('react-native-reanimated', () => ({}));
jest.mock('@andp/core/src/AndpUtils', () => ({}), { virtual: true });
jest.mock('../styles/common/common-style', () => ({}), { virtual: true });
jest.mock('../styles/custom/custom-style', () => ({}), { virtual: true });
jest.mock('../utils/Utils', () => ({}));
jest.mock('../utils/FormEventsUtils', () => ({ handleChange: jest.fn() }));

const VALUE_INDEX = 7;

function storedValue(input: string, format: string, isTimeField = false): any {
  const handleChange = formEventsUtils.handleChange as jest.Mock;
  handleChange.mockClear();
  handleDateChange(
    { editable: true } as any,
    // Fixed offset, so that the test does not depend on the time zone of the machine
    moment.utc(input, format, true).utcOffset(60, true),
    isTimeField,
    input,
  );
  expect(handleChange).toHaveBeenCalledTimes(1);
  return handleChange.mock.calls[0][VALUE_INDEX];
}

test('stores a date with the selected day instead of converting it to UTC', () => {
  expect(storedValue('01.12.2026', 'DD.MM.YYYY')).toBe('2026-12-01T00:00:00+01:00');
});

test('stores date and time in local time with offset', () => {
  expect(storedValue('01.12.2026 14:30', 'DD.MM.YYYY HH:mm')).toBe('2026-12-01T14:30:00+01:00');
});

test('stores only the time for time fields', () => {
  expect(storedValue('14:30', 'HH:mm', true)).toBe('14:30');
});
