import React from 'react';
import AiGeneratorKartuSoalView, { type UnifiedGeneratorProps } from '../generator/AiGeneratorKartuSoalView';

export type SilabusGeneratorTabProps = UnifiedGeneratorProps;

export default function SilabusGeneratorTab(props: SilabusGeneratorTabProps) {
  return <AiGeneratorKartuSoalView {...props} />;
}
