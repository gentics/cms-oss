/**
 * How long ago `date` was, in the UI language, short: "now", "5 min. ago", "2 hr. ago", "yesterday", "3 days ago"
 * (German: "jetzt", "vor 5 Min.", "vor 2 Std.", "gestern", "vor 3 Tagen"). Minutes below an hour, hours below a day,
 * days beyond, as in the Design Studio mockup. `now` is for tests.
 */
export function formatRelativeTime(date: Date, language: string, now = new Date()): string {
    const format = new Intl.RelativeTimeFormat(language, { style: 'short', numeric: 'auto' });
    const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);

    if (minutes < 1) {
        return format.format(0, 'second');
    }

    if (minutes < 60) {
        return format.format(-minutes, 'minute');
    }

    const hours = Math.round(minutes / 60);

    if (hours < 24) {
        return format.format(-hours, 'hour');
    }

    return format.format(-Math.round(hours / 24), 'day');
}
