import { useShop } from '../store';
import type { Job } from '../types';
import { FOLLOW_UP_OUTCOMES } from '../lib/estimate';
import { today } from '../lib/format';
import { Button } from './ui';

/** One-tap answers for the last follow-up ask on an estimate. */
export default function FollowUpButtons({ job }: { job: Job }) {
  const { dispatch } = useShop();
  if (job.status !== 'estimate') return null;

  return (
    <div className="follow-up-ask">
      <span className="muted">Asked:</span>
      <div className="follow-up-buttons">
        {FOLLOW_UP_OUTCOMES.map((option) => (
          <Button
            key={option.id}
            variant="secondary"
            size="sm"
            aria-label={`Mark estimate #${job.number} as asked: ${option.label}`}
            aria-pressed={job.followUp?.outcome === option.id}
            onClick={() =>
              dispatch({
                type: 'job/followUp',
                id: job.id,
                outcome: option.id,
                date: today(),
              })
            }
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
