/** A configured public web address is branding, separate from federation identity. */
export function publicWebDomain(webURL?: string): string {
  if (!webURL) return '';
  try {
    const url = new URL(webURL);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.host : '';
  } catch {
    return '';
  }
}
