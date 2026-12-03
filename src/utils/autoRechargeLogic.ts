export interface AutoRechargeValidationInput {
  enabled: boolean;
  selectedCardId?: string | null;
  cardId?: string | null;
  threshold?: number | null;
  rechargeAmount?: number | null;
  paymentMethod?: string | null;
}

export interface AutoRechargeValidationResult {
  isValid: boolean;
  errorTitle?: string;
  errorMessage?: string;
}

export const MIN_AUTO_RECHARGE_AMOUNT = 10;
export const MAX_AUTO_RECHARGE_AMOUNT = 500;
export const MIN_AUTO_RECHARGE_THRESHOLD = 10;
export const MIN_THRESHOLD_AMOUNT = MIN_AUTO_RECHARGE_THRESHOLD;
export const STANDARD_BUS_FARE = 4.4;

/**
 * Validates the Auto Recharge configuration rules according to bank and transport regulations.
 */
export function validateAutoRechargeConfig(
  input: AutoRechargeValidationInput
): AutoRechargeValidationResult {
  if (!input.enabled) {
    return { isValid: true };
  }

  const cardId = input.selectedCardId ?? input.cardId ?? null;
  if (!cardId) {
    return {
      isValid: false,
      errorTitle: 'Selecione o passe',
      errorMessage: 'Escolha o passe de transporte que deve receber a recarga automática.',
    };
  }

  const threshold = input.threshold ?? null;
  if (
    threshold === null ||
    !Number.isFinite(threshold) ||
    threshold < MIN_AUTO_RECHARGE_THRESHOLD
  ) {
    return {
      isValid: false,
      errorTitle: 'Limite mínimo inválido',
      errorMessage: `O saldo mínimo para disparo automático deve ser de pelo menos R$ ${MIN_AUTO_RECHARGE_THRESHOLD},00.`,
    };
  }

  const rechargeAmount = input.rechargeAmount ?? null;
  if (
    rechargeAmount === null ||
    !Number.isFinite(rechargeAmount) ||
    rechargeAmount < MIN_AUTO_RECHARGE_AMOUNT ||
    rechargeAmount > MAX_AUTO_RECHARGE_AMOUNT
  ) {
    return {
      isValid: false,
      errorTitle: 'Valor de recarga inválido',
      errorMessage: `Por regras de segurança, a recarga automática deve ser entre R$ ${MIN_AUTO_RECHARGE_AMOUNT},00 e R$ ${MAX_AUTO_RECHARGE_AMOUNT},00.`,
    };
  }

  if (!input.paymentMethod) {
    return {
      isValid: false,
      errorTitle: 'Escolha o pagamento',
      errorMessage: 'Selecione uma forma de pagamento válida para a recarga automática.',
    };
  }

  return { isValid: true };
}

/**
 * Determines whether the auto-recharge should be triggered based on current balance and threshold.
 */
export function shouldTriggerAutoRecharge(
  currentBalance: number,
  threshold: number | null,
  enabled: boolean = true
): boolean {
  if (!enabled || threshold === null || !Number.isFinite(threshold)) return false;
  if (!Number.isFinite(currentBalance)) return false;
  return currentBalance <= threshold;
}

/**
 * Calculates the projected new balance and estimated number of bus rides after a recharge.
 */
export function calculateRechargeResult(
  currentBalance: number,
  rechargeAmount: number,
  fare: number = STANDARD_BUS_FARE
): { newBalance: number; newRides: number; estimatedRides: number } {
  const safeCurrent = Number.isFinite(currentBalance) ? currentBalance : 0;
  const safeRecharge = Number.isFinite(rechargeAmount) ? rechargeAmount : 0;
  const newBalance = Number((safeCurrent + safeRecharge).toFixed(2));
  const newRides = fare > 0 ? Math.floor(newBalance / fare) : 0;
  return { newBalance, newRides, estimatedRides: newRides };
}
