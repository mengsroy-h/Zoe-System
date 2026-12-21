import { glideExperimentState } from '../behaviors/glide-experiment';
import { useStoreValue } from '../hooks/useStore';

export function GlideTick() {
    const tick = useStoreValue(glideExperimentState, (s) => s.tick);
    if (!tick) return null;
    return <span className="glide-tick" aria-hidden="true">{String(tick)}</span>;
}
