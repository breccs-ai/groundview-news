import type { QualityReviewResult } from '@/lib/article-review-ai';

/**
 * What happens to a writer's article after the automated review. The numbers are the
 * owner's decisions (26 Nov 2026); change them here, in one place.
 *
 *  - auto_publish: goes live without waiting for the owner. Only for writers the owner has
 *    already approved articles from, and only when the review is clearly positive.
 *  - to_human: the owner's queue. Anything the automation is unsure of, or could not check.
 *  - auto_reject: sent back to the writer with the reviewer's notes.
 *
 * A review that could not run, was declined by the model, or was cut off NEVER rejects an
 * article: it goes to the owner, who is told why.
 */
export const REVIEW_POLICY = {
  autoPublishMinScore: 80,
  autoRejectBelowScore: 50,
  /** Articles by this writer that a human approved before auto-publishing is allowed. */
  trustedWriterMinArticles: 2,
  /** Paid reviews allowed per article, so repeated resubmission cannot run up the bill. */
  maxAutomatedReviewsPerArticle: 3,
} as const;

export type ReviewDecision = {
  action: 'auto_publish' | 'to_human' | 'auto_reject';
  reason: string;
};

export function decideReviewOutcome(input: {
  review: QualityReviewResult;
  /** True when the content-moderation check ran and passed. */
  moderationPassed: boolean;
  /** Published articles by this writer that were approved by a human (not auto-published). */
  humanApprovedByWriter: number;
}): ReviewDecision {
  const { review } = input;
  if (review.status !== 'ok') {
    return { action: 'to_human', reason: `automated review unavailable: ${review.reason}` };
  }
  const { quality_score: score, recommendation } = review.assessment;

  if (score < REVIEW_POLICY.autoRejectBelowScore) {
    return { action: 'auto_reject', reason: `score ${score} is below ${REVIEW_POLICY.autoRejectBelowScore}` };
  }

  const blockers: string[] = [];
  if (score < REVIEW_POLICY.autoPublishMinScore) blockers.push(`score ${score} is below ${REVIEW_POLICY.autoPublishMinScore}`);
  if (recommendation !== 'approve') blockers.push(`the reviewer recommended "${recommendation}"`);
  if (!input.moderationPassed) blockers.push('the content moderation check did not run');
  if (input.humanApprovedByWriter < REVIEW_POLICY.trustedWriterMinArticles) {
    blockers.push(
      `the writer has ${input.humanApprovedByWriter} of ${REVIEW_POLICY.trustedWriterMinArticles} human-approved articles needed for auto-publish`,
    );
  }
  if (blockers.length > 0) return { action: 'to_human', reason: blockers.join('; ') };

  return { action: 'auto_publish', reason: `score ${score}, approved, trusted writer` };
}
