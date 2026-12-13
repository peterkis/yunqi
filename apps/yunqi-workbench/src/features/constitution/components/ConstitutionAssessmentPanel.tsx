import { useEffect, useMemo, useRef } from 'react';
import { AsyncState } from '../../../components/feedback/AsyncState';
import { InlineText } from '../../../components/design/InlineText';
import { useConstitutionQuestionnaire } from '../hooks/useConstitution';
import { mapQuestionnaire, type ConstitutionContextViewModel } from '../presentation/map-constitution';
import { ConstitutionForm, type ConstitutionFormProps } from './ConstitutionForm';
import { ConstitutionContext, ConstitutionContextDetails } from './ConstitutionContext';

/** Mounting owns one local answer session; removing the panel discards it. */
export function ConstitutionAssessmentPanel({ context, currentFallback, actionsEnabled = true, onProgressChange }:
  Pick<ConstitutionFormProps, 'onProgressChange' | 'actionsEnabled' | 'currentFallback'> & { readonly context?: ConstitutionContextViewModel }) {
  const questionnaire = useConstitutionQuestionnaire();
  const model = useMemo(() => questionnaire.data && mapQuestionnaire(questionnaire.data), [questionnaire.data]);
  // A refresh failure must preserve an active answer sheet. Finishing it lets
  // the empty entry show a later refresh failure until the next successful load.
  const established = useRef(false);
  useEffect(() => {
    if (questionnaire.data && !questionnaire.isError && !questionnaire.isFetching) established.current = true;
  }, [questionnaire.data, questionnaire.isError, questionnaire.isFetching, questionnaire.dataUpdatedAt]);
  const blocking = !questionnaire.data || (questionnaire.isError && !established.current);
  return (
    <div className="constitution-workspace">
      <AsyncState
        data={model}
        error={blocking ? questionnaire.error : null}
        isPending={questionnaire.isPending}
        loadingMessage="正在加载体质量表"
        errorMessage="体质量表加载失败"
        onRetry={() => { void questionnaire.refetch(); }}
        wrapFeedback={feedback => <>
          <ConstitutionContext context={context} currentFallback={currentFallback} />
          {feedback}
          <ConstitutionContextDetails context={context} />
          {context?.birth &&
            <footer className="constitution-session-footer"><InlineText>答卷仅存本次会话，不入库 · 结束即销毁</InlineText></footer>}
        </>}
        renderData={(data) => <ConstitutionForm questionnaire={data} context={context} currentFallback={currentFallback}
          onProgressChange={onProgressChange} onSessionChange={active => { established.current = active; }} actionsEnabled={actionsEnabled} />}
      />
    </div>
  );
}
