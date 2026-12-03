import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  PassCard,
  Transaction,
  User,
  AutoRechargeConfig,
  ScreenType,
  TransitNotification,
  TransitLineStatus,
  PaymentCard,
  ConfirmDialogOptions,
  SuccessReceiptData,
  CardType,
  FamilyMember,
  PendingCreditRequest,
} from '../types';
import {
  PASS_TYPE_OPTIONS,
  calculateRidesCount,
  getFareForPassType,
  isFreePass,
  isStudentPass,
} from '../utils/passTypes';
import { shouldTriggerAutoRecharge } from '../utils/autoRechargeLogic';
import { setSecureItem, getSecureItem, deleteSecureItem, SECURE_KEYS } from '../services/secureStorage';
import { mysqlApiService, MysqlUserFullState } from '../services/mysqlApiService';

export type AppNotificationType = 'warning' | 'error' | 'success' | 'info';

export interface AppNotification {
  title: string;
  message: string;
  type: AppNotificationType;
  onDismiss?: () => void;
}

interface AppContextData {
  user: User;
  isLoggedIn: boolean;
  hasCompletedPassSelection: boolean;
  isScreenLoading: boolean;
  familyMembers: FamilyMember[];
  balanceLoanRequest: PendingCreditRequest | null;
  creditReserveRequest: PendingCreditRequest | null;
  isDarkMode: boolean;
  toggleTheme: () => void;
  currentScreen: ScreenType;
  cards: PassCard[];
  selectedCard: PassCard | null;
  transactions: Transaction[];
  autoRecharge: AutoRechargeConfig;
  notifications: TransitNotification[];
  transitLines: TransitLineStatus[];
  paymentCards: PaymentCard[];

  // Modals
  isQrModalOpen: boolean;
  isStatementModalOpen: boolean;
  isNewCardModalOpen: boolean;
  isNotificationsModalOpen: boolean;
  isProofModalOpen: boolean;
  isAddCardModalOpen: boolean;
  isChatModalOpen: boolean;
  isTermsModalOpen: boolean;
  isPrivacyModalOpen: boolean;
  isNetworkModalOpen: boolean;
  socialAuthModal: { provider: 'google' | 'apple'; mode: 'login' | 'register' | 'link' } | null;
  confirmDialog: ConfirmDialogOptions | null;
  successReceipt: SuccessReceiptData | null;
  notification: AppNotification | null;

  // Navigation
  setCurrentScreen: (screen: ScreenType) => void;
  goBackScreen: (screen: ScreenType) => void;
  setSelectedCardId: (id: string) => void;

  // Modals setters
  setQrModalOpen: (open: boolean) => void;
  setStatementModalOpen: (open: boolean) => void;
  setNewCardModalOpen: (open: boolean) => void;
  setNotificationsModalOpen: (open: boolean) => void;
  setProofModalOpen: (open: boolean) => void;
  setAddCardModalOpen: (open: boolean) => void;
  setChatModalOpen: (open: boolean) => void;
  setTermsModalOpen: (open: boolean) => void;
  setPrivacyModalOpen: (open: boolean) => void;
  setNetworkModalOpen: (open: boolean) => void;
  openSocialAuthModal: (provider: 'google' | 'apple', mode: 'login' | 'register' | 'link') => void;
  closeSocialAuthModal: () => void;
  authenticateSocialAccount: (
    provider: 'google' | 'apple',
    name: string,
    email: string,
    mode: 'login' | 'register' | 'link'
  ) => void;
  unlinkSocialAccount: (provider: 'google' | 'apple') => void;
  showConfirmDialog: (options: ConfirmDialogOptions) => void;
  closeConfirmDialog: () => void;
  showSuccessReceipt: (receipt: SuccessReceiptData) => void;
  closeSuccessReceipt: () => void;
  showNotification: (
    title: string,
    message: string,
    type?: AppNotificationType,
    onDismiss?: () => void
  ) => void;
  closeNotification: () => void;

  // Auth & Access
  login: (identifier: string, pass?: string) => boolean;
  loginAsync: (identifier: string, pass: string) => Promise<boolean>;
  loginWithPhone: (phone: string) => boolean;
  loginWithPhoneAsync: (phone: string) => Promise<boolean>;
  enterDemoMode: () => void;
  verifyCurrentPassword: (password: string) => Promise<boolean>;
  refreshUserState: () => Promise<void>;
  completePassSelection: (passType: CardType) => void;
  addFamilyMember: (member: Omit<FamilyMember, 'id'>) => boolean;
  removeFamilyMember: (memberId: string) => void;
  requestBalanceLoan: (amount: number) => void;
  settleBalanceLoan: (paymentMethod: string) => void;
  requestCreditReserve: (amount: number, paymentMethod: string) => void;
  settleCreditReserve: (paymentMethod: string) => void;
  logout: () => void;
  deleteAccountAsync: (password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (
    name: string,
    cpf: string,
    email: string,
    phone: string,
    password: string,
    whatsappAlerts: boolean,
    birthDate?: string
  ) => void;
  registerAsync: (
    name: string,
    cpf: string,
    email: string,
    phone: string,
    password: string,
    whatsappAlerts: boolean,
    birthDate?: string
  ) => Promise<{ ok: boolean; error?: string; field?: string }>;
  updateUser: (updates: Partial<User>) => void;
  resetPassword: (identifier: string, newPass: string) => boolean;
  resetPasswordAsync: (identifier: string, newPass: string) => Promise<boolean>;

  // Operations
  rechargeCard: (cardId: string, amount: number, paymentMethod: string) => void;
  validateBoarding: (cardId: string) => {
    ok: boolean;
    error?: string;
    fareCharged?: number;
    newBalance?: number;
    autoRecharged?: boolean;
  };
  transferBalance: (
    sourceId: string,
    targetInfo: string,
    amount: number,
    isExternal: boolean,
    options?: { paidViaMercadoPago?: boolean; paymentMethod?: string }
  ) => boolean;
  toggleCardBlock: (cardId: string) => void;
  addNewCard: (card: Omit<PassCard, 'id' | 'balance' | 'ridesCount' | 'isBlocked'>) => void;
  addPaymentCard: (card: PaymentCard) => void;
  removePaymentCard: (cardId: string) => void;
  updateAutoRecharge: (config: Partial<AutoRechargeConfig>) => void;
  markNotificationAsRead: (id: string) => void;
  renewStudentProof: (cardId: string, fileName: string) => void;
  syncCorporateBalance: (cardId: string) => void;
}

const INITIAL_USER: User = {
  name: '',
  cpf: '',
  email: '',
  phone: '',
  biometricsEnabled: false,
  twoFactorEnabled: false,
  whatsappAlerts: false,
  role: 'commuter',
  kycStatus: 'verified',
};

const INITIAL_AUTO_RECHARGE: AutoRechargeConfig = {
  enabled: false,
  threshold: null,
  rechargeAmount: null,
  paymentMethod: null,
  notificationsWhatsapp: false,
};

const MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const hasWebLocalStorage = (): boolean => {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
};

/**
 * Armazenamento estritamente local por dispositivo/navegador.
 * Na Web usa localStorage para impedir que token de sessão ou tema vazem
 * entre computadores diferentes pela tabela compartilhada `user_sessions`.
 */
const deviceStorage = {
  async get(key: string): Promise<string | null> {
    if (hasWebLocalStorage()) {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    }
    return getSecureItem(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (hasWebLocalStorage()) {
      try {
        window.localStorage.setItem(key, value);
        return;
      } catch {
        // Fallback silencioso
      }
    }
    await setSecureItem(key, value);
  },
  async remove(key: string): Promise<void> {
    if (hasWebLocalStorage()) {
      try {
        window.localStorage.removeItem(key);
        return;
      } catch {
        // Fallback silencioso
      }
    }
    await deleteSecureItem(key);
  },
};

function extractServerToken(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const candidate = (response as { token?: unknown }).token;
  return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : null;
}

async function persistServerToken(token: string | null): Promise<void> {
  if (!token) return;
  await deviceStorage.set(SECURE_KEYS.AUTH_TOKEN, token);
  await deviceStorage.set('user_token', token);
  mysqlApiService.setAuthToken(token);
}

async function clearServerToken(): Promise<void> {
  await deviceStorage.remove(SECURE_KEYS.AUTH_TOKEN);
  await deviceStorage.remove('user_token');
  mysqlApiService.clearAuthToken();
}

async function getStoredAuthToken(): Promise<string | null> {
  const primary = await deviceStorage.get(SECURE_KEYS.AUTH_TOKEN);
  if (primary) return primary;
  return deviceStorage.get('user_token');
}

function toSqlValidityDate(validity?: string): string | undefined {
  if (!validity) return undefined;
  const str = validity.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const brDate = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(str);
  if (brDate) return `${brDate[3]}-${brDate[2]}-${brDate[1]}`;
  const yearMatch = /(\d{4})/.exec(str);
  if (yearMatch) return `${yearMatch[1]}-12-31`;
  return undefined;
}

function formatValidityLabel(validity?: string): string | undefined {
  if (!validity) return undefined;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(validity).trim());
  if (!iso) return validity;
  const monthIdx = Number(iso[2]) - 1;
  const monthLabel = MONTH_LABELS[monthIdx] || iso[2];
  return `${monthLabel} / ${iso[1]}`;
}

const AppContext = createContext<AppContextData>({} as AppContextData);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User>(INITIAL_USER);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [hasCompletedPassSelection, setHasCompletedPassSelection] = useState(false);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [balanceLoanRequest, setBalanceLoanRequest] = useState<PendingCreditRequest | null>(null);
  const [creditReserveRequest, setCreditReserveRequest] =
    useState<PendingCreditRequest | null>(null);
  const [registeredPassword, setRegisteredPassword] = useState('');
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [currentScreen, setCurrentScreenState] = useState<ScreenType>('welcome');
  const [isScreenLoading, setIsScreenLoading] = useState(false);
  const navigationTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setCurrentScreen = (screen: ScreenType) => {
    if (navigationTimeout.current) {
      clearTimeout(navigationTimeout.current);
      navigationTimeout.current = null;
    }
    if (screen === currentScreen && !isScreenLoading) return;
    setIsScreenLoading(false);
    setCurrentScreenState(screen);
  };

  const goBackScreen = (screen: ScreenType) => {
    if (navigationTimeout.current) {
      clearTimeout(navigationTimeout.current);
      navigationTimeout.current = null;
    }
    setCurrentScreenState(screen);
    setIsScreenLoading(false);
  };

  useEffect(
    () => () => {
      if (navigationTimeout.current) clearTimeout(navigationTimeout.current);
    },
    []
  );

  const toggleTheme = () => {
    setIsDarkMode((previous) => {
      const next = !previous;
      void deviceStorage.set('theme_dark_mode', next ? 'true' : 'false');
      return next;
    });
  };

  const [cards, setCards] = useState<PassCard[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifications, setNotifications] = useState<TransitNotification[]>([]);
  const [transitLines] = useState<TransitLineStatus[]>([
    {
      id: 'line-1-azul',
      code: 'L1 • Azul',
      name: 'Linha 1 - Azul (Metrô SP)',
      status: 'normal',
      color: '#0153A0',
      description: 'Jabaquara ↔ Tucuruvi • Intervalo médio de 2 min • Catracas QR e NFC ativas.',
    },
    {
      id: 'line-3-vermelha',
      code: 'L3 • Vermelha',
      name: 'Linha 3 - Vermelha (Metrô SP)',
      status: 'normal',
      color: '#EE372F',
      description: 'Corinthians-Itaquera ↔ Palmeiras-Barra Funda • Operação regular em toda a linha.',
    },
    {
      id: 'line-4-amarela',
      code: 'L4 • Amarela',
      name: 'Linha 4 - Amarela (ViaQuatro)',
      status: 'normal',
      color: '#F5B700',
      description: 'Luz ↔ Vila Sônia • Integração gratuita com terminais urbanos e linhas metropolitanas.',
    },
    {
      id: 'line-9-esmeralda',
      code: 'L9 • Esmeralda',
      name: 'Linha 9 - Esmeralda (ViaMobilidade)',
      status: 'normal',
      color: '#00A88E',
      description: 'Osasco ↔ Mendes-Vila Natal • Circulação normal nos dois sentidos.',
    },
    {
      id: 'sptrans-corredores',
      code: 'SPTrans • Ônibus',
      name: 'Corredores Municipais & EMTU',
      status: 'normal',
      color: '#003EC8',
      description: 'Frota municipal e intermunicipal operando regularmente com leitura instantânea.',
    },
  ]);
  const [paymentCards, setPaymentCards] = useState<PaymentCard[]>([]);
  const [autoRecharge, setAutoRecharge] = useState<AutoRechargeConfig>(INITIAL_AUTO_RECHARGE);

  // Modals state
  const [isQrModalOpen, setQrModalOpen] = useState(false);
  const [isStatementModalOpen, setStatementModalOpen] = useState(false);
  const [isNewCardModalOpen, setNewCardModalOpen] = useState(false);
  const [isNotificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [isProofModalOpen, setProofModalOpen] = useState(false);
  const [isAddCardModalOpen, setAddCardModalOpen] = useState(false);
  const [isChatModalOpen, setChatModalOpen] = useState(false);
  const [isTermsModalOpen, setTermsModalOpen] = useState(false);
  const [isPrivacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [isNetworkModalOpen, setNetworkModalOpen] = useState(false);
  const [socialAuthModal, setSocialAuthModal] = useState<{
    provider: 'google' | 'apple';
    mode: 'login' | 'register' | 'link';
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogOptions | null>(null);
  const [successReceipt, setSuccessReceipt] = useState<SuccessReceiptData | null>(null);
  const [notification, setNotification] = useState<AppNotification | null>(null);

  const selectedCard = selectedCardId
    ? cards.find((card) => card.id === selectedCardId) || null
    : null;

  const currentUserId = user.id || user.cpf || user.email || '';

  const resetLocalSessionState = () => {
    setRegisteredPassword('');
    setUser(INITIAL_USER);
    setCards([]);
    setSelectedCardId(null);
    setTransactions([]);
    setPaymentCards([]);
    setAutoRecharge(INITIAL_AUTO_RECHARGE);
    setFamilyMembers([]);
    setBalanceLoanRequest(null);
    setCreditReserveRequest(null);
    setNotifications([]);
    setQrModalOpen(false);
    setStatementModalOpen(false);
    setNewCardModalOpen(false);
    setNotificationsModalOpen(false);
    setHasCompletedPassSelection(false);
    setIsLoggedIn(false);
  };

  const applyMysqlUserState = (state: MysqlUserFullState) => {
    const normalizedCards = (state.cards || []).map((card) => ({
      ...card,
      validity: formatValidityLabel(card.validity),
    }));

    setUser(state.user);
    setHasCompletedPassSelection(Boolean(state.hasCompletedPassSelection));
    setCards(normalizedCards);
    setSelectedCardId((prevId) =>
      prevId && normalizedCards.some((card) => card.id === prevId)
        ? prevId
        : normalizedCards[0]?.id || null
    );
    setTransactions(state.transactions || []);
    setPaymentCards(state.paymentCards || []);
    setAutoRecharge(state.autoRecharge || INITIAL_AUTO_RECHARGE);
    setFamilyMembers(state.familyMembers || []);
    setBalanceLoanRequest(state.balanceLoanRequest || null);
    setCreditReserveRequest(state.creditReserveRequest || null);
    setNotifications(state.notifications || []);
  };

  const refreshUserState = async () => {
    if (!currentUserId) return;
    const state = await mysqlApiService.getUserState(currentUserId);
    if (state) {
      applyMysqlUserState(state);
    }
  };

  // Hidrata somente se houver um token de sessão salvo localmente neste dispositivo
  useEffect(() => {
    let mounted = true;

    const bootstrapSession = async () => {
      const themeVal = await deviceStorage.get('theme_dark_mode');
      if (mounted && themeVal !== null) {
        setIsDarkMode(themeVal === 'true');
      }

      const storedToken = await getStoredAuthToken();
      if (!storedToken) {
        return;
      }

      mysqlApiService.setAuthToken(storedToken);

      try {
        const res = await mysqlApiService.getCurrentSession();
        if (!mounted) return;
        if (res?.ok && res.isLoggedIn && res.state) {
          applyMysqlUserState(res.state);
          setIsLoggedIn(true);
          setCurrentScreenState(res.state.hasCompletedPassSelection ? 'home' : 'passSelection');
        } else {
          await clearServerToken();
        }
      } catch {
        // Em caso de falha temporária de rede, mantém na tela inicial sem expor outra conta
      }
    };

    void bootstrapSession();

    return () => {
      mounted = false;
    };
  }, []);

  const openSocialAuthModal = (
    provider: 'google' | 'apple',
    mode: 'login' | 'register' | 'link'
  ) => {
    setSocialAuthModal({ provider, mode });
  };

  const closeSocialAuthModal = () => {
    setSocialAuthModal(null);
  };

  const authenticateSocialAccount = (
    provider: 'google' | 'apple',
    name: string,
    email: string,
    mode: 'login' | 'register' | 'link'
  ) => {
    const cleanName = name.trim() || 'Passageiro SmartCard';
    const cleanEmail = email.trim().toLowerCase();
    const providerLabel = provider === 'google' ? 'Google' : 'Apple';

    if (mode === 'link') {
      const updates =
        provider === 'google' ? { googleAccount: cleanEmail } : { appleAccount: cleanEmail };
      setUser((prev) => ({
        ...prev,
        email: prev.email || cleanEmail,
        ...updates,
      }));
      if (currentUserId) {
        void mysqlApiService.updateUser(currentUserId, updates);
      }
      setSocialAuthModal(null);
      showNotification(
        `Conta ${providerLabel} Vinculada`,
        `A conta ${cleanEmail} foi conectada ao seu perfil com sucesso.`,
        'success'
      );
      return;
    }

    setSocialAuthModal(null);

    mysqlApiService
      .authenticateSocial({
        provider,
        name: cleanName,
        email: cleanEmail,
        mode,
      })
      .then(async (res) => {
        if (res?.inactive) {
          setCurrentScreen('register');
          showNotification(
            'Conta Inativada',
            res.error ||
              'Esta conta foi inativada. Realize o cadastro novamente para reativar seu acesso.',
            'error'
          );
          return;
        }

        if (!res?.ok || !res.state) {
          showNotification(
            `Falha no acesso com ${providerLabel}`,
            res?.error || 'Não foi possível autenticar sua conta no servidor. Tente novamente.',
            'error'
          );
          return;
        }

        await persistServerToken(extractServerToken(res));
        applyMysqlUserState(res.state);
        setIsLoggedIn(true);
        setCurrentScreen(res.state.hasCompletedPassSelection ? 'home' : 'passSelection');
      })
      .catch(() => {
        showNotification(
          'Erro de Conexão',
          `Não foi possível concluir o acesso com ${providerLabel}. Verifique sua conexão.`,
          'error'
        );
      });
  };

  const unlinkSocialAccount = (provider: 'google' | 'apple') => {
    const providerLabel = provider === 'google' ? 'Google' : 'Apple';
    setUser((prev) => ({
      ...prev,
      ...(provider === 'google' ? { googleAccount: undefined } : { appleAccount: undefined }),
    }));
    if (currentUserId) {
      void mysqlApiService.updateUser(
        currentUserId,
        (provider === 'google' ? { googleAccount: null } : { appleAccount: null }) as any
      );
    }
    showNotification(
      `Conta ${providerLabel} Desconectada`,
      `O vínculo com sua conta ${providerLabel} foi removido do banco de dados.`,
      'info'
    );
  };

  const showConfirmDialog = (options: ConfirmDialogOptions) => {
    setConfirmDialog(options);
  };

  const closeConfirmDialog = () => {
    setConfirmDialog(null);
  };

  const showSuccessReceipt = (receipt: SuccessReceiptData) => {
    setSuccessReceipt(receipt);
  };

  const closeSuccessReceipt = () => {
    setSuccessReceipt(null);
  };

  const showNotification = (
    title: string,
    message: string,
    type: AppNotificationType = 'warning',
    onDismiss?: () => void
  ) => {
    setNotification({ title, message, type, onDismiss });
  };

  const closeNotification = () => {
    const onDismiss = notification?.onDismiss;
    setNotification(null);
    onDismiss?.();
  };

  const login = (identifier: string, pass?: string) => {
    if (!pass) return false;
    const isEmail = identifier.includes('@');
    const matchesRegisteredAccount = isEmail
      ? Boolean(user.email) && identifier.trim().toLowerCase() === user.email.trim().toLowerCase()
      : Boolean(user.cpf) && identifier.replace(/\D/g, '') === user.cpf.replace(/\D/g, '');

    mysqlApiService.loginUser(identifier, pass).then(async (res) => {
      if (res?.ok && res.state) {
        await persistServerToken(extractServerToken(res));
        applyMysqlUserState(res.state);
        setRegisteredPassword(pass);
        setIsLoggedIn(true);
        setCurrentScreen(res.state.hasCompletedPassSelection ? 'home' : 'passSelection');
      } else if (!res && matchesRegisteredAccount && user.cpf && user.email) {
        const regRes = await mysqlApiService.registerUser({
          id: user.id,
          name: user.name,
          cpf: user.cpf,
          email: user.email,
          phone: user.phone,
          birthDate: user.birthDate,
          password: pass,
          whatsappAlerts: Boolean(user.whatsappAlerts),
        });
        if (regRes?.ok) {
          const retryLogin = await mysqlApiService.loginUser(identifier, pass);
          if (retryLogin?.ok && retryLogin.state) {
            await persistServerToken(extractServerToken(retryLogin));
            applyMysqlUserState(retryLogin.state);
          }
        }
      }
    });

    if (!registeredPassword || !matchesRegisteredAccount || pass !== registeredPassword) {
      return false;
    }

    setIsLoggedIn(true);
    setCurrentScreen(hasCompletedPassSelection ? 'home' : 'passSelection');

    setCards((prev) =>
      prev.map((c) => ({
        ...c,
        holder: user.name ? user.name.toUpperCase() : c.holder,
      }))
    );
    return true;
  };

  const loginAsync = async (identifier: string, pass: string): Promise<boolean> => {
    if (!pass) return false;

    const res = await mysqlApiService.loginUser(identifier, pass);
    if (res?.inactive) {
      setCurrentScreen('register');
      setTimeout(() => {
        showNotification(
          'Conta Inativada',
          res.error ||
            'Esta conta foi inativada. Realize o cadastro novamente para reativar seu acesso.',
          'error'
        );
      }, 60);
      return false;
    }

    if (res?.ok && res.state) {
      await persistServerToken(extractServerToken(res));
      applyMysqlUserState(res.state);
      setRegisteredPassword(pass);
      setIsLoggedIn(true);
      setCurrentScreen(res.state.hasCompletedPassSelection ? 'home' : 'passSelection');
      return true;
    }

    if (res && res.ok === false) {
      if (res.error && /bloquead/i.test(res.error)) {
        showNotification('Conta Bloqueada', res.error, 'error');
      }
      return false;
    }

    // Fallback estritamente offline caso o servidor esteja inacessível
    const isEmail = identifier.includes('@');
    const matchesLocal = isEmail
      ? Boolean(user.email) && identifier.trim().toLowerCase() === user.email.trim().toLowerCase()
      : Boolean(user.cpf) && identifier.replace(/\D/g, '') === user.cpf.replace(/\D/g, '');

    if (registeredPassword && matchesLocal && pass === registeredPassword) {
      setIsLoggedIn(true);
      setCurrentScreen(hasCompletedPassSelection ? 'home' : 'passSelection');
      return true;
    }

    return false;
  };

  const loginWithPhone = (identifier: string) => {
    const clean = identifier.trim().toLowerCase();
    const isEmail = clean.includes('@');
    const phoneDigits = identifier.replace(/\D/g, '');
    const matchesLocal = isEmail
      ? Boolean(user.email) && clean === user.email.trim().toLowerCase()
      : Boolean(phoneDigits) && phoneDigits === user.phone.replace(/\D/g, '');

    if (!matchesLocal) return false;

    setIsLoggedIn(true);
    setCurrentScreen(hasCompletedPassSelection ? 'home' : 'passSelection');

    mysqlApiService.loginWithPhone(identifier).then(async (res) => {
      if (res?.ok && res.state) {
        await persistServerToken(extractServerToken(res));
        applyMysqlUserState(res.state);
      }
    });

    setCards((prev) =>
      prev.map((card) => ({
        ...card,
        holder: user.name ? user.name.toUpperCase() : card.holder,
      }))
    );
    return true;
  };

  const loginWithPhoneAsync = async (identifier: string): Promise<boolean> => {
    const res = await mysqlApiService.loginWithPhone(identifier);

    if (res?.inactive) {
      setCurrentScreen('register');
      setTimeout(() => {
        showNotification(
          'Conta Inativada',
          res.error ||
            'Esta conta foi inativada. Realize o cadastro novamente para reativar seu acesso.',
          'error'
        );
      }, 60);
      return false;
    }

    if (res?.ok && res.state) {
      await persistServerToken(extractServerToken(res));
      applyMysqlUserState(res.state);
      setIsLoggedIn(true);
      setCurrentScreen(res.state.hasCompletedPassSelection ? 'home' : 'passSelection');
      return true;
    }

    if (res && res.ok === false) {
      return false;
    }

    return loginWithPhone(identifier);
  };

  const enterDemoMode = () => {
    if (!__DEV__) return;

    const demoCard = PASS_TYPE_OPTIONS.comum;
    const card: PassCard = {
      id: 'demo-card',
      type: 'comum',
      title: demoCard.title,
      tag: demoCard.tag,
      number: '1234',
      balance: 42.5,
      ridesCount: 9,
      holder: user.name ? user.name.toUpperCase() : 'PASSAGEIRO DEMO',
      isBlocked: false,
      colors: demoCard.colors,
    };

    setUser((previous) => ({
      ...previous,
      name: previous.name || 'Passageiro Demo',
    }));
    setCards((currentCards) => (currentCards.length > 0 ? currentCards : [card]));
    setSelectedCardId((currentId) => currentId || card.id);
    setHasCompletedPassSelection(true);
    setIsLoggedIn(true);
    setCurrentScreen('home');

    mysqlApiService
      .enterDemoMode({
        userId: user.id || user.cpf || 'usr_demo_smartcard',
        name: user.name || 'Passageiro Demo',
        card,
      })
      .then(async (res) => {
        if (res?.ok && res.state) {
          await persistServerToken(extractServerToken(res));
          applyMysqlUserState(res.state);
        }
      });
  };

  const verifyCurrentPassword = async (password: string): Promise<boolean> => {
    const clean = password.trim();
    if (!clean) return false;
    if (registeredPassword && clean === registeredPassword) return true;
    const identifier = user.email || user.cpf;
    if (!identifier) return false;
    const res = await mysqlApiService.loginUser(identifier, clean);
    return Boolean(res?.ok);
  };

  const completePassSelection = (passType: CardType) => {
    const option = PASS_TYPE_OPTIONS[passType];
    const generatedSuffix = String(Math.floor(1000 + Math.random() * 9000));
    const isStudent = isStudentPass(passType);
    const card: PassCard = {
      id: `card-${Date.now()}-1`,
      type: passType,
      title: option.title,
      tag: option.tag,
      number: generatedSuffix,
      balance: 0,
      ridesCount: isFreePass(passType) ? 999 : 0,
      holder: (user.name || 'PASSAGEIRO SMARTCARD').toUpperCase(),
      isBlocked: false,
      colors: option.colors,
      ...(isStudent ? { validity: 'Dez / 2026', remainingQuota: 44 } : {}),
    };

    setCards((currentCards) => [...currentCards, card]);
    setSelectedCardId(card.id);
    setHasCompletedPassSelection(true);
    setCurrentScreen('home');

    void mysqlApiService.createPassCard({
      ...card,
      validity: isStudent ? toSqlValidityDate(card.validity) : undefined,
      userId: currentUserId,
      markPassSelectionComplete: true,
    });
  };

  const addFamilyMember = (member: Omit<FamilyMember, 'id'>) => {
    if (familyMembers.length >= 4) return false;
    const newMember: FamilyMember = { ...member, id: `family-member-${Date.now()}` };
    setFamilyMembers((currentMembers) => [...currentMembers, newMember]);
    if (currentUserId) {
      void mysqlApiService.addFamilyMember(currentUserId, newMember);
    }
    return true;
  };

  const removeFamilyMember = (memberId: string) => {
    setFamilyMembers((currentMembers) => currentMembers.filter((m) => m.id !== memberId));
    void mysqlApiService.deleteFamilyMember(memberId);
  };

  const requestBalanceLoan = (amount: number) => {
    setBalanceLoanRequest({
      amount,
      paymentMethod: 'Mercado Pago Pix',
      requestedAt: new Date().toISOString(),
      status: 'pending',
    });
    const targetCard = selectedCard || cards[0];
    if (targetCard) {
      rechargeCard(targetCard.id, amount, 'Empréstimo Emergencial (Mercado Pago)');
    }
    if (currentUserId) {
      void mysqlApiService.createCreditRequest({
        userId: currentUserId,
        requestType: 'balance_loan',
        amount,
        paymentMethod: 'Mercado Pago Pix',
      });
    }
  };

  const settleBalanceLoan = (paymentMethod: string) => {
    setBalanceLoanRequest(null);
    if (currentUserId) {
      void mysqlApiService.settleCreditRequest({
        userId: currentUserId,
        requestType: 'balance_loan',
        paymentMethod,
      });
    }
  };

  const requestCreditReserve = (amount: number, paymentMethod: string) => {
    setCreditReserveRequest({
      amount,
      paymentMethod,
      requestedAt: new Date().toISOString(),
      status: 'pending',
    });
    const targetCard = selectedCard || cards[0];
    if (targetCard) {
      rechargeCard(targetCard.id, amount, `Reserva de Crédito (${paymentMethod})`);
    }
    if (currentUserId) {
      void mysqlApiService.createCreditRequest({
        userId: currentUserId,
        requestType: 'credit_reserve',
        amount,
        paymentMethod,
      });
    }
  };

  const settleCreditReserve = (paymentMethod: string) => {
    setCreditReserveRequest(null);
    if (currentUserId) {
      void mysqlApiService.settleCreditRequest({
        userId: currentUserId,
        requestType: 'credit_reserve',
        paymentMethod,
      });
    }
  };

  const logout = () => {
    Promise.resolve(mysqlApiService.logoutSession())
      .catch(() => {})
      .finally(() => {
        void clearServerToken();
      });

    resetLocalSessionState();
    setCurrentScreen('login');
  };

  const deleteAccountAsync = async (
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanPassword = password.trim();
    if (!cleanPassword) {
      return { ok: false, error: 'Digite a senha da sua conta para confirmar a inativação.' };
    }

    const res = await mysqlApiService.deleteUserAccount({
      userId: currentUserId,
      cpf: user.cpf,
      email: user.email,
      password: cleanPassword,
    });

    if (!res || !res.ok) {
      return {
        ok: false,
        error: res?.error || 'Não foi possível inativar a conta. Verifique sua senha e tente novamente.',
      };
    }

    await clearServerToken();
    resetLocalSessionState();
    setCurrentScreen('register');

    return { ok: true };
  };

  const registerAsync = async (
    name: string,
    cpf: string,
    email: string,
    phone: string,
    password: string,
    whatsappAlerts: boolean,
    birthDate?: string
  ): Promise<{ ok: boolean; error?: string; field?: string }> => {
    const formattedName = name.trim();
    const newUserId = `usr_${Date.now()}`;

    const res = await mysqlApiService.registerUser({
      id: newUserId,
      name: formattedName,
      cpf,
      email,
      phone,
      birthDate,
      password,
      whatsappAlerts,
    });

    if (res && !res.ok) {
      return {
        ok: false,
        field: res.field,
        error: res.error || 'Este CPF, e-mail ou celular já está cadastrado em outra conta.',
      };
    }

    if (!res) {
      if (user.cpf && user.cpf.replace(/\D/g, '') === cpf.replace(/\D/g, '')) {
        return {
          ok: false,
          field: 'cpf',
          error: 'Este CPF já está cadastrado em outra conta.',
        };
      }
      if (user.email && user.email.trim().toLowerCase() === email.trim().toLowerCase()) {
        return {
          ok: false,
          field: 'email',
          error: 'Este e-mail já está cadastrado em outra conta.',
        };
      }
      if (user.phone && user.phone.replace(/\D/g, '') === phone.replace(/\D/g, '')) {
        return {
          ok: false,
          field: 'phone',
          error: 'Este número de celular já está cadastrado em outra conta.',
        };
      }
    }

    await clearServerToken();
    resetLocalSessionState();

    const savedId = res?.user?.id || newUserId;
    setUser({
      id: savedId,
      name: formattedName,
      cpf,
      email,
      phone,
      birthDate,
      role: 'commuter',
      kycStatus: 'verified',
      biometricsEnabled: false,
      twoFactorEnabled: false,
      whatsappAlerts,
    });
    setRegisteredPassword(password);
    setIsLoggedIn(false);
    setCurrentScreen('login');
    return { ok: true };
  };

  const register = (
    name: string,
    cpf: string,
    email: string,
    phone: string,
    password: string,
    whatsappAlerts: boolean,
    birthDate?: string
  ) => {
    void registerAsync(name, cpf, email, phone, password, whatsappAlerts, birthDate);
  };

  const updateUser = (updates: Partial<User>) => {
    setUser((prev) => ({ ...prev, ...updates }));
    if (currentUserId) {
      void mysqlApiService.updateUser(currentUserId, updates);
    }
  };

  const resetPassword = (identifier: string, newPassword: string) => {
    const cleanId = identifier.trim().toLowerCase();
    const matchesEmail = Boolean(user.email) && cleanId === user.email.trim().toLowerCase();
    const matchesCpf =
      Boolean(user.cpf) && identifier.replace(/\D/g, '') === user.cpf.replace(/\D/g, '');
    if (!matchesEmail && !matchesCpf) return false;
    setRegisteredPassword(newPassword);
    void mysqlApiService.resetPassword(identifier, newPassword);
    return true;
  };

  const resetPasswordAsync = async (identifier: string, newPassword: string): Promise<boolean> => {
    const mysqlOk = await mysqlApiService.resetPassword(identifier, newPassword);
    if (mysqlOk) {
      setRegisteredPassword(newPassword);
      return true;
    }

    const cleanId = identifier.trim().toLowerCase();
    const matchesEmail = Boolean(user.email) && cleanId === user.email.trim().toLowerCase();
    const matchesCpf =
      Boolean(user.cpf) && identifier.replace(/\D/g, '') === user.cpf.replace(/\D/g, '');
    if (matchesEmail || matchesCpf) {
      setRegisteredPassword(newPassword);
      return true;
    }
    return false;
  };

  const rechargeCard = (cardId: string, amount: number, paymentMethod: string) => {
    if (!Number.isFinite(amount) || amount <= 0) return;

    setCards((prev) =>
      prev.map((c) => {
        if (c.id === cardId) {
          const newBal = Number((c.balance + amount).toFixed(2));
          return {
            ...c,
            balance: newBal,
            ridesCount: calculateRidesCount(newBal, c.type),
          };
        }
        return c;
      })
    );

    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      cardId,
      type: 'recharge',
      title: 'Recarga de Saldo',
      subtitle: `${paymentMethod} • Confirmado`,
      amount,
      date: 'Hoje',
      time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      icon: 'bolt',
    };

    setTransactions((prev) => [newTx, ...prev]);

    const newNotif: TransitNotification = {
      id: `notif-${Date.now()}`,
      title: 'Recarga Confirmada',
      message: `R$ ${amount.toFixed(2).replace('.', ',')} creditados via ${paymentMethod}.`,
      time: 'Agora mesmo',
      type: 'recharge',
      read: false,
      icon: 'bolt',
    };
    setNotifications((prev) => [newNotif, ...prev]);

    if (currentUserId) {
      void mysqlApiService.rechargeCard(cardId, {
        userId: currentUserId,
        txId: newTx.id,
        amount,
        paymentMethod,
        title: newTx.title,
        date: newTx.date,
        time: newTx.time,
        icon: newTx.icon,
      });
    }
  };

  const validateBoarding = (cardId: string) => {
    const card = cards.find((c) => c.id === cardId);
    if (!card) {
      return { ok: false, error: 'Passe não encontrado.' };
    }
    if (card.isBlocked) {
      return {
        ok: false,
        error: 'Este passe está bloqueado. Desbloqueie na tela de cartões antes de embarcar.',
      };
    }

    const fare = getFareForPassType(card.type);
    const free = isFreePass(card.type);
    if (!free && card.balance < fare) {
      return {
        ok: false,
        error: `Saldo insuficiente (R$ ${card.balance.toFixed(2).replace('.', ',')}). Tarifa deste passe: R$ ${fare.toFixed(2).replace('.', ',')}.`,
      };
    }

    const newBalance = free ? card.balance : Number((card.balance - fare).toFixed(2));
    const nextQuota =
      isStudentPass(card.type) && typeof card.remainingQuota === 'number'
        ? Math.max(0, card.remainingQuota - 1)
        : card.remainingQuota;

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              balance: newBalance,
              ridesCount: calculateRidesCount(newBalance, c.type),
              remainingQuota: nextQuota,
            }
          : c
      )
    );

    const timeNow = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const tripTx: Transaction = {
      id: `tx-trip-${Date.now()}`,
      cardId,
      type: 'trip',
      title: `Embarque • ${card.title}`,
      subtitle: free
        ? 'Catraca QR • Isenção Tarifária'
        : `Catraca QR • Tarifa R$ ${fare.toFixed(2).replace('.', ',')}`,
      amount: free ? 0 : -fare,
      date: 'Hoje',
      time: timeNow,
      icon: 'directions-bus',
    };
    setTransactions((prev) => [tripTx, ...prev]);

    let autoRecharged = false;
    if (
      !free &&
      autoRecharge.enabled &&
      autoRecharge.rechargeAmount &&
      shouldTriggerAutoRecharge(newBalance, autoRecharge.threshold, autoRecharge.enabled)
    ) {
      autoRecharged = true;
      rechargeCard(
        cardId,
        autoRecharge.rechargeAmount,
        `Recarga Automática (${autoRecharge.paymentMethod || 'Pix'})`
      );
    }

    return { ok: true, fareCharged: fare, newBalance, autoRecharged };
  };

  const transferBalance = (
    sourceId: string,
    targetInfo: string,
    amount: number,
    isExternal: boolean,
    options?: { paidViaMercadoPago?: boolean; paymentMethod?: string }
  ): boolean => {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    const paidViaMp = Boolean(options?.paidViaMercadoPago);
    const paymentLabel =
      options?.paymentMethod || (paidViaMp ? 'Mercado Pago Pix' : 'Saldo do Passe');

    const src = cards.find((c) => c.id === sourceId);
    if (!paidViaMp) {
      if (!src || src.isBlocked || src.balance < amount) return false;
      if (!isExternal && sourceId === targetInfo) return false;
    }

    setCards((prev) =>
      prev.map((c) => {
        if (!paidViaMp && c.id === sourceId) {
          const newBal = Number((c.balance - amount).toFixed(2));
          return { ...c, balance: newBal, ridesCount: calculateRidesCount(newBal, c.type) };
        }
        if (!isExternal && c.id === targetInfo) {
          const newBal = Number((c.balance + amount).toFixed(2));
          return { ...c, balance: newBal, ridesCount: calculateRidesCount(newBal, c.type) };
        }
        return c;
      })
    );

    const timeNow = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const newTxId = `tx-${Date.now()}`;
    const newTransactions: Transaction[] = [];

    if (!isExternal && paidViaMp) {
      newTransactions.push({
        id: newTxId,
        cardId: targetInfo,
        type: 'transfer_in',
        title: 'Crédito via Transferência',
        subtitle: `${paymentLabel} • Sem taxa`,
        amount,
        date: 'Hoje',
        time: timeNow,
        icon: 'call-received',
      });
    } else {
      newTransactions.push({
        id: newTxId,
        cardId: sourceId || targetInfo,
        type: 'transfer_out',
        title: isExternal ? `Transferência p/ ${targetInfo}` : 'Transferência entre passes',
        subtitle: `${paymentLabel} • Sem taxa`,
        amount: -amount,
        date: 'Hoje',
        time: timeNow,
        icon: 'swap-horiz',
      });
      if (!isExternal && targetInfo) {
        newTransactions.push({
          id: `${newTxId}-in`,
          cardId: targetInfo,
          type: 'transfer_in',
          title: 'Transferência Recebida',
          subtitle: `Recebido de ${src?.title || 'outro passe'}`,
          amount,
          date: 'Hoje',
          time: timeNow,
          icon: 'call-received',
        });
      }
    }

    setTransactions((prev) => [...newTransactions, ...prev]);

    if (currentUserId) {
      void mysqlApiService.transferBalance({
        userId: currentUserId,
        txId: newTxId,
        sourceId,
        targetInfo,
        amount,
        isExternal,
        paidViaMercadoPago: paidViaMp,
        paymentMethod: paymentLabel,
      });
    }

    return true;
  };

  const toggleCardBlock = (cardId: string) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, isBlocked: !c.isBlocked } : c))
    );
    void mysqlApiService.toggleCardBlock(cardId);
  };

  const addNewCard = (cardData: Omit<PassCard, 'id' | 'balance' | 'ridesCount' | 'isBlocked'>) => {
    const isStudent = isStudentPass(cardData.type);
    const displayValidity = isStudent
      ? formatValidityLabel(cardData.validity) || 'Dez / 2026'
      : undefined;

    const newCard: PassCard = {
      ...cardData,
      number: cardData.number || String(Math.floor(1000 + Math.random() * 9000)),
      holder: (cardData.holder || user.name || 'PASSAGEIRO SMARTCARD').toUpperCase(),
      id: `card-${Date.now()}`,
      balance: 0,
      ridesCount: isFreePass(cardData.type) ? 999 : 0,
      isBlocked: false,
      ...(isStudent
        ? {
            validity: displayValidity,
            remainingQuota: cardData.remainingQuota ?? 44,
          }
        : {}),
    };

    setCards((prev) => [...prev, newCard]);
    setSelectedCardId(newCard.id);

    if (currentUserId) {
      void mysqlApiService.createPassCard({
        ...newCard,
        validity: isStudent ? toSqlValidityDate(newCard.validity) : undefined,
        userId: currentUserId,
      });
    }
  };

  const addPaymentCard = (card: PaymentCard) => {
    setPaymentCards((prev) => [card, ...prev]);
    if (currentUserId) {
      void mysqlApiService.addPaymentCard(currentUserId, card);
    }
  };

  const removePaymentCard = (cardId: string) => {
    setPaymentCards((prev) => prev.filter((c) => c.id !== cardId));
    void mysqlApiService.deletePaymentCard(cardId);
  };

  const updateAutoRecharge = (config: Partial<AutoRechargeConfig>) => {
    setAutoRecharge((prev) => {
      const next = { ...prev, ...config };
      if (currentUserId) {
        void mysqlApiService.updateAutoRecharge(currentUserId, next);
      }
      return next;
    });
  };

  const markNotificationAsRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    void mysqlApiService.markNotificationAsRead(id);
  };

  const renewStudentProof = (cardId: string, fileName: string) => {
    const targetCard = cards.find((c) => c.id === cardId);
    setCards((prev) =>
      prev.map((c) => {
        if (c.id === cardId) {
          return {
            ...c,
            validity: 'Dez / 2027',
            remainingQuota: 50,
          };
        }
        return c;
      })
    );

    const cardLabel = targetCard?.title || 'Passe Estudantil';
    const newNotif: TransitNotification = {
      id: `notif-${Date.now()}`,
      title: 'Comprovante Aprovado',
      message: `Comprovante ${fileName} validado. Seu ${cardLabel} foi renovado até Dez/2027 com cota de 50 viagens.`,
      time: 'Agora mesmo',
      type: 'transit',
      read: false,
      icon: 'school',
    };
    setNotifications((prev) => [newNotif, ...prev]);
    if (currentUserId) {
      void mysqlApiService.renewStudentProof(cardId, currentUserId, fileName);
    }
  };

  const syncCorporateBalance = (cardId: string) => {
    const targetCard = cards.find((c) => c.id === cardId);
    const alreadySyncedToday = transactions.some(
      (t) => t.cardId === cardId && t.title === 'Depósito Convênio Corporativo' && t.date === 'Hoje'
    );
    if (alreadySyncedToday) {
      showNotification(
        'Benefício Já Sincronizado',
        'O crédito corporativo de hoje já foi sincronizado neste Vale-Transporte.',
        'info'
      );
      return;
    }

    const BONUS = 50.0;
    const companyLabel = targetCard?.companyName || user.companyName || 'Benefício Corporativo';
    setCards((prev) =>
      prev.map((c) => {
        if (c.id === cardId) {
          const newBal = Number((c.balance + BONUS).toFixed(2));
          return {
            ...c,
            balance: newBal,
            ridesCount: calculateRidesCount(newBal, c.type),
          };
        }
        return c;
      })
    );

    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      cardId,
      type: 'recharge',
      title: 'Depósito Convênio Corporativo',
      subtitle: `${companyLabel} • Folha de Pagamento`,
      amount: BONUS,
      date: 'Hoje',
      time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      icon: 'domain',
    };
    setTransactions((prev) => [newTx, ...prev]);

    if (currentUserId) {
      void mysqlApiService.rechargeCard(cardId, {
        userId: currentUserId,
        txId: newTx.id,
        amount: BONUS,
        paymentMethod: companyLabel,
        title: newTx.title,
        date: newTx.date,
        time: newTx.time,
        icon: newTx.icon,
      });
    }
  };

  return (
    <AppContext.Provider
      value={{
        user,
        isLoggedIn,
        hasCompletedPassSelection,
        isScreenLoading,
        familyMembers,
        balanceLoanRequest,
        creditReserveRequest,
        isDarkMode,
        toggleTheme,
        currentScreen,
        cards,
        selectedCard,
        transactions,
        autoRecharge,
        notifications,
        transitLines,
        paymentCards,
        isQrModalOpen,
        isStatementModalOpen,
        isNewCardModalOpen,
        isNotificationsModalOpen,
        isProofModalOpen,
        isAddCardModalOpen,
        isChatModalOpen,
        isTermsModalOpen,
        isPrivacyModalOpen,
        isNetworkModalOpen,
        socialAuthModal,
        confirmDialog,
        successReceipt,
        notification,
        setCurrentScreen,
        goBackScreen,
        setSelectedCardId,
        setQrModalOpen,
        setStatementModalOpen,
        setNewCardModalOpen,
        setNotificationsModalOpen,
        setProofModalOpen,
        setAddCardModalOpen,
        setChatModalOpen,
        setTermsModalOpen,
        setPrivacyModalOpen,
        setNetworkModalOpen,
        openSocialAuthModal,
        closeSocialAuthModal,
        authenticateSocialAccount,
        unlinkSocialAccount,
        showConfirmDialog,
        closeConfirmDialog,
        showSuccessReceipt,
        closeSuccessReceipt,
        showNotification,
        closeNotification,
        login,
        loginAsync,
        loginWithPhone,
        loginWithPhoneAsync,
        enterDemoMode,
        verifyCurrentPassword,
        refreshUserState,
        completePassSelection,
        addFamilyMember,
        removeFamilyMember,
        requestBalanceLoan,
        settleBalanceLoan,
        requestCreditReserve,
        settleCreditReserve,
        logout,
        deleteAccountAsync,
        register,
        registerAsync,
        updateUser,
        resetPassword,
        resetPasswordAsync,
        rechargeCard,
        validateBoarding,
        transferBalance,
        toggleCardBlock,
        addNewCard,
        addPaymentCard,
        removePaymentCard,
        updateAutoRecharge,
        markNotificationAsRead,
        renewStudentProof,
        syncCorporateBalance,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => useContext(AppContext);
