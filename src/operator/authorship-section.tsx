/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { externalHttpUrl } from '../communities/external-talk-input'
import type { AuthorshipDispute } from './authorship-store'

export const authorshipSection = (disputes: readonly AuthorshipDispute[]) => (
  <section>
    <h2>作者からの異議申し立て（{disputes.length} 件）</h2>
    {disputes.length === 0 ? (
      <p>確認待ちの申し立てはありません。</p>
    ) : (
      disputes.map((dispute) => (
        <div>
          <p>
            <a
              href={externalHttpUrl(dispute.source) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
            >
              配布元で確認する ↗
            </a>{' '}
            <code>{dispute.source}</code>
          </p>
          <p>
            元の登録者：@{dispute.owner} ／ 申し立てた人：@{dispute.claimant}
          </p>
          <p>
            確認コード：<code>{dispute.code}</code>
          </p>
          <form method="post" action={`/authorship-disputes/${dispute.id}`}>
            <PageButton variant="outline" name="decision" value="accepted">
              認めて元の登録を削除する
            </PageButton>
            <PageButton variant="outline" name="decision" value="rejected">
              退ける
            </PageButton>
          </form>
        </div>
      ))
    )}
  </section>
)
