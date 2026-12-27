/** Value for a datetime-local input, in local time like the database's SYSDATETIME(). */
export const toInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
