/**
 * One thing a person can take with them: what it is, said in their language
 * and with its file type in parentheses ("Published version (zip)"), and
 * where it comes from. The work that fills a download place builds these.
 */
export type DownloadLink = Readonly<{ label: string; href: string }>
