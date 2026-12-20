import { useState } from 'react'
import { DateTime } from 'luxon'
import type { GratitudeLeafDto } from '@shared/types'
import {
  useAuthMutations,
  useAuthStatus,
  useGratitudeMedia,
  useGratitudeMutations
} from '../../api/hooks'
import { BigButton, Dialog } from '../../components/ui'
import { PinDialog } from '../../components/PinDialog'
import { ZONE } from '../../stores/uiStore'
import { GratitudeBadge } from './TreeIllustration'

export function LeafDetailDialog({
  leaf,
  canDelete,
  onClose
}: {
  leaf: GratitudeLeafDto | null
  canDelete: boolean
  onClose: () => void
}) {
  const mut = useGratitudeMutations()
  const { data: auth } = useAuthStatus()
  const authMut = useAuthMutations()
  const [pinPrompt, setPinPrompt] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)

  const needsMedia = leaf !== null && leaf.kind !== 'text'
  const { data: media, isPending: mediaLoading, error: mediaErr } = useGratitudeMedia(leaf?.id ?? null, needsMedia)

  const performDelete = (): void => {
    if (!leaf) return
    mut.deleteLeaf.mutate(
      { id: leaf.id },
      {
        onSuccess: () => {
          setPinPrompt(false)
          onClose()
        }
      }
    )
  }

  const requestDelete = (): void => {
    if (auth?.pinSet && !auth.unlocked) {
      setPinError(null)
      setPinPrompt(true)
      return
    }
    performDelete()
  }

  if (!leaf) return null

  const formattedDate = DateTime.fromISO(leaf.createdAt).setZone(ZONE).toFormat('LLLL d, yyyy · h:mm a')

  return (
    <>
      <Dialog open onClose={onClose} size="lg">
        <div className="flex w-full flex-col gap-4">
          <div className="flex items-center gap-3">
            <GratitudeBadge
              kind={leaf.kind}
              authorName={leaf.authorName}
              color={leaf.authorColor}
              className="h-13 w-13 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-display text-2xl font-semibold text-ink">{leaf.authorName}</h3>
              <p className="text-sm font-bold text-ink-faint">{formattedDate}</p>
            </div>
          </div>

          {leaf.kind === 'text' && (
            <div className="rounded-2xl bg-paper-deep/45 p-5">
              <p className="whitespace-pre-wrap font-display text-2xl leading-relaxed text-ink">{leaf.textBody}</p>
            </div>
          )}

          {leaf.kind === 'drawing' && (
            <div className="flex flex-col gap-3">
              <div className="flex min-h-56 items-center justify-center overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF8]">
                {mediaLoading ? (
                  <p className="text-base font-bold text-ink-faint">Loading drawing…</p>
                ) : mediaErr || !media ? (
                  <p className="text-base font-bold text-ember-deep">Could not load drawing.</p>
                ) : (
                  <img src={media.dataUrl} alt={leaf.caption ?? `${leaf.authorName}'s drawing`} className="max-h-[420px] w-full object-contain" />
                )}
              </div>
              {leaf.caption && (
                <p className="whitespace-pre-wrap text-center font-display text-xl font-semibold text-ink">{leaf.caption}</p>
              )}
            </div>
          )}

          {leaf.kind === 'voice' && (
            <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/45 p-5">
              {mediaLoading ? (
                <p className="text-base font-bold text-ink-faint">Loading voice message…</p>
              ) : mediaErr || !media ? (
                <p className="text-base font-bold text-ember-deep">Could not load voice message.</p>
              ) : (
                <audio controls src={media.dataUrl} className="w-full" />
              )}
              {leaf.durationMs !== null && (
                <p className="text-sm font-bold text-ink-faint">
                  Duration: {Math.max(1, Math.round(leaf.durationMs / 1000))} seconds
                </p>
              )}
              {leaf.caption && (
                <p className="whitespace-pre-wrap font-display text-xl font-semibold text-ink">{leaf.caption}</p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {canDelete ? (
              <BigButton
                variant="danger"
                onClick={requestDelete}
                disabled={mut.deleteLeaf.isPending}
              >
                Delete Leaf
              </BigButton>
            ) : (
              <span className="text-sm font-bold text-ink-faint">Read-only family tree</span>
            )}
            <BigButton onClick={onClose}>Close</BigButton>
          </div>
        </div>
      </Dialog>

      <PinDialog
        open={pinPrompt}
        title="Enter parent PIN to delete"
        error={pinError}
        onClose={() => {
          setPinPrompt(false)
          setPinError(null)
        }}
        onUnlocked={performDelete}
        onSubmit={(pin) =>
          authMut.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (res.valid) {
                  setPinError(null)
                  performDelete()
                } else {
                  setPinError('Wrong PIN — try again')
                }
              }
            }
          )
        }
      />
    </>
  )
}
