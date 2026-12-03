import { CardType } from '../types';

export interface PassTypeOption {
  type: CardType;
  label: string;
  title: string;
  tag: string;
  description: string;
  fare: number;
  isFree?: boolean;
  icon:
    | 'directions-bus'
    | 'school'
    | 'workspace-premium'
    | 'business-center'
    | 'accessible'
    | 'elderly'
    | 'volunteer-activism';
  colors: [string, string, ...string[]];
}

export const STANDARD_FARE = 4.4;
export const STUDENT_FARE = 2.2;

export const PASS_TYPE_OPTIONS: Record<CardType, PassTypeOption> = {
  comum: {
    type: 'comum',
    label: 'Comum',
    title: 'Passe Comum',
    tag: 'Tarifa Padrão',
    description: 'Uso geral no transporte coletivo com tarifa padrão (R$ 4,40).',
    fare: STANDARD_FARE,
    icon: 'directions-bus',
    colors: ['#003ec8', '#0d53fc'],
  },
  estudante: {
    type: 'estudante',
    label: 'Escolar',
    title: 'Passe Escolar',
    tag: 'Meia Tarifa 50%',
    description: 'Estudantes de ensino fundamental, médio ou técnico (meia-tarifa R$ 2,20).',
    fare: STUDENT_FARE,
    icon: 'school',
    colors: ['#004e92', '#006c4a'],
  },
  universitario: {
    type: 'universitario',
    label: 'Universitário',
    title: 'Passe Universitário',
    tag: 'Meia Tarifa 50%',
    description: 'Estudantes de graduação e pós-graduação com comprovante (R$ 2,20).',
    fare: STUDENT_FARE,
    icon: 'workspace-premium',
    colors: ['#312e81', '#2563eb'],
  },
  vt: {
    type: 'vt',
    label: 'Vale-Transporte',
    title: 'Vale-Transporte',
    tag: 'Benefício Corporativo',
    description: 'Créditos de transporte vinculados ao benefício corporativo (R$ 4,40).',
    fare: STANDARD_FARE,
    icon: 'business-center',
    colors: ['#0f766e', '#0369a1'],
  },
  pcd: {
    type: 'pcd',
    label: 'PCD',
    title: 'Passe PCD Gratuito',
    tag: 'Isenção Tarifária',
    description: 'Gratuidade garantida para pessoas com deficiência.',
    fare: 0,
    isFree: true,
    icon: 'accessible',
    colors: ['#006c4a', '#16a34a'],
  },
  idoso: {
    type: 'idoso',
    label: 'Idoso',
    title: 'Passe Idoso Gratuito',
    tag: 'Isenção 60+',
    description: 'Gratuidade no transporte urbano para passageiros com 60 anos ou mais.',
    fare: 0,
    isFree: true,
    icon: 'elderly',
    colors: ['#7c2d12', '#b45309'],
  },
  especial: {
    type: 'especial',
    label: 'Especial',
    title: 'Passe Especial',
    tag: 'Entidade Beneficente',
    description: 'Destinado a representantes e atendidos por entidades beneficentes.',
    fare: STANDARD_FARE,
    icon: 'volunteer-activism',
    colors: ['#6b21a8', '#9333ea'],
  },
};

export const PASS_TYPES: CardType[] = Object.keys(PASS_TYPE_OPTIONS) as CardType[];
export const PASS_TYPE_LIST: PassTypeOption[] = Object.values(PASS_TYPE_OPTIONS);

export function isStudentPass(type: CardType): boolean {
  return type === 'estudante' || type === 'universitario';
}

export function isFreePass(type: CardType): boolean {
  return Boolean(PASS_TYPE_OPTIONS[type]?.isFree);
}

export function getFareForPassType(type: CardType): number {
  return PASS_TYPE_OPTIONS[type]?.fare ?? STANDARD_FARE;
}

export function calculateRidesCount(balance: number, type: CardType): number {
  if (isFreePass(type)) return 999;
  const fare = getFareForPassType(type);
  if (!Number.isFinite(balance) || balance <= 0 || fare <= 0) return 0;
  return Math.floor(balance / fare);
}
