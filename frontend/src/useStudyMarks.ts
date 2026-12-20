import { useCallback, useEffect } from "react";
import { operation } from "./api";
import type { StudyMark } from "./ContentHeader";
import { useAction } from "./hooks";
import { invalidateLibrary } from "./library";

/** Record opening the item once, and mark it studied, skipped or bookmarked on request. */
export function useStudyMarks(
  id: string,
  pathId: string | null,
  reload: () => void,
  enabled: boolean
) {
  const action = useAction();
  useEffect(() => {
    if (!enabled) {
      return;
    }
    operation("record_activity", { id, event: "opened", path_id: pathId }).catch(() => undefined);
  }, [enabled, id, pathId]);
  const mark = useCallback(
    (event: StudyMark) => {
      if (!enabled) {
        return;
      }
      action.run(
        () => operation("record_activity", { id, event, path_id: pathId }),
        () => {
          invalidateLibrary();
          reload();
        }
      );
    },
    [action, enabled, id, pathId, reload]
  );
  return { mark, pending: action.pending, error: action.error };
}
