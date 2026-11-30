import { redirect } from 'next/navigation';

/**
 * The old contributor sign-up form. Writer applications now go through /write-for-us/apply, which supports
 * Continue with Google, checks the applicant's sign-in, and records acceptance of the Contributor Terms.
 * This address stays so old links, bookmarks and emails keep working.
 */
export default function JournalistRegisterRedirect() {
  redirect('/write-for-us/apply');
}
