const MAX_ATTEMPTS = 5;
const RETRY_DELAYS_SECONDS = [60, 300, 900, 3600];

function errorCode(status) {
  return `provider_http_${Number(status) || 0}`.slice(0, 40);
}

/**
 * Sends only a minimal operational alert. No visitor PII or form content is
 * included in the provider request. The encrypted submission remains private.
 */
export async function deliverAdminNotifications(env, limit = 10) {
  // Sending is opt-in per environment; scheduled invocations remain inert by default.
  if (env.ADMIN_NOTIFICATIONS_ENABLED !== "true") {
    return { processed: 0, skipped: true, reason: "notifications_disabled" };
  }

  if (
    !env.DB ||
    !env.RESEND_API_KEY ||
    !env.ADMIN_NOTIFICATION_EMAIL ||
    !env.NOTIFICATION_FROM_EMAIL
  ) {
    return { processed: 0, skipped: true };
  }

  let processed = 0;
  const startTime = Math.floor(Date.now() / 1000);

  await env.DB.prepare(`
    UPDATE admin_notification_outbox
    SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'retry' END,
        next_attempt_at = CASE WHEN attempts >= ? THEN NULL ELSE ? END,
        last_error_code = 'delivery_lease_expired'
    WHERE status = 'sending'
      AND next_attempt_at IS NOT NULL
      AND next_attempt_at <= ?
  `).bind(
    MAX_ATTEMPTS,
    MAX_ATTEMPTS,
    startTime,
    startTime
  ).run();

  for (let index = 0; index < Math.min(Math.max(limit, 1), 25); index += 1) {
    const now = Math.floor(Date.now() / 1000);

    const claimed = await env.DB.prepare(`
      UPDATE admin_notification_outbox
      SET status = 'sending',
          attempts = attempts + 1,
          next_attempt_at = ?,
          last_error_code = NULL
      WHERE id = (
        SELECT id
        FROM admin_notification_outbox
        WHERE status IN ('queued', 'retry')
          AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
          AND attempts < ?
        ORDER BY created_at ASC
        LIMIT 1
      )
      RETURNING id, submission_id, attempts, created_at
    `).bind(
      now + 300,
      now,
      MAX_ATTEMPTS
    ).first();

    if (!claimed) break;

    processed += 1;
    const claimedSubmissionKey = claimed.submission_id;

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          "content-type": "application/json",
          "idempotency-key": `admin-notification-${claimedSubmissionKey}`,
        },
        body: JSON.stringify({
          from: env.NOTIFICATION_FROM_EMAIL,
          to: [env.ADMIN_NOTIFICATION_EMAIL],
          subject: `Nouvelle demande Forfait Mobile Box — ${claimed.submission_id}`,
          text: [
            "Une nouvelle demande a été enregistrée.",
            `Référence : ${claimed.submission_id}`,
            `Reçue (UTC) : ${new Date(
              claimed.created_at * 1000
            ).toISOString()}`,
            "Ouvrez l'administration privée pour consulter le dossier après authentification.",
          ].join("\n"),
        }),
      });

      if (!response.ok) {
        throw new Error(errorCode(response.status));
      }

      await env.DB.prepare(`
        UPDATE admin_notification_outbox
        SET status = 'sent',
            sent_at = ?,
            next_attempt_at = NULL,
            last_error_code = NULL
        WHERE id = ?
          AND status = 'sending'
      `).bind(
        now,
        claimed.id
      ).run();

    } catch (error) {
      const attempts = Number(claimed.attempts) || 1;
      const exhausted = attempts >= MAX_ATTEMPTS;

      const delay = RETRY_DELAYS_SECONDS[
        Math.min(attempts - 1, RETRY_DELAYS_SECONDS.length - 1)
      ];

      const code = String(error?.message || "provider_error")
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 40);

      await env.DB.prepare(`
        UPDATE admin_notification_outbox
        SET status = ?,
            next_attempt_at = ?,
            last_error_code = ?
        WHERE id = ?
          AND status = 'sending'
      `).bind(
        exhausted ? "failed" : "retry",
        exhausted ? null : now + delay,
        code,
        claimed.id
      ).run();
    }
  }

  return { processed, skipped: false };
}