import { isApiError } from '../api/ApiError';
import { t } from '../i18n';

/** What to tell the person when the consent page or the in-app bot install is refused. */
export function describeAuthorizeError(e: unknown): string {
  if (isApiError(e)) {
    if (e.message === 'access_denied' && e.description?.includes('private')) return t('oauth.botPrivate');
    if (e.description === 'invalid redirect_uri') return t('oauth.invalidRedirect');
    if (e.description) return e.description;
    if (e.message === 'invalid_scope' || e.message === 'invalid_client') return t('oauth.invalidRequest');
  }
  return t('oauth.failed');
}
