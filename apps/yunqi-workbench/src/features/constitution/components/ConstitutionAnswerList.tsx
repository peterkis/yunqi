import { useLayoutEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ConstitutionQuestionnaireViewModel } from '../presentation/map-constitution';

type Props = Pick<ConstitutionQuestionnaireViewModel, 'questions' | 'options'> & {
  readonly answers: Readonly<Record<string, number>>;
  readonly focusIndex: number;
  readonly onEdit: (index: number) => void;
};

export function ConstitutionAnswerList({ questions, options, answers, focusIndex, onEdit }: Props) {
  const activeRow = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { activeRow.current?.focus(); }, []);
  return <ol className="constitution-answer-list" aria-label="已作答题目">
    {questions.map((question, index) => <li key={question.id}>
      <button type="button" ref={index === focusIndex ? activeRow : undefined} onClick={() => onEdit(index)}>
        <span className="num">第 {index + 1} 题</span>
        <span>{question.text}</span>
        <strong>{options.find(option => option.value === answers[question.id])?.label}</strong>
        <ChevronRight aria-hidden="true" />
      </button>
    </li>)}
  </ol>;
}
