import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Animated,
  Image,
  ActivityIndicator,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import QRCode from 'qrcode';
import { Colors, DarkColors } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { InteractiveButton } from './InteractiveButton';

export const QRCodeModal: React.FC = () => {
  const {
    isQrModalOpen,
    setQrModalOpen,
    selectedCard,
    cards,
    validateBoarding,
    setCurrentScreen,
    isDarkMode,
    showNotification,
  } = useApp();
  const themeColors = isDarkMode ? DarkColors : Colors;
  const styles = createStyles(themeColors);

  const [secondsLeft, setSecondsLeft] = useState(15);
  const [pulseAnim] = useState(new Animated.Value(1));
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [currentToken, setCurrentToken] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(true);

  const cardToDisplay = selectedCard || cards[0] || null;
  const cardNumber = cardToDisplay?.number || 'DIGITAL';

  // Gera o QR Code dinâmico sincronizado com o token exibido
  const generateTurnstileQRCode = async () => {
    if (!cardToDisplay || cardToDisplay.isBlocked) {
      setQrDataUrl('');
      setIsGenerating(false);
      return;
    }

    try {
      setIsGenerating(true);
      const epochStep = Math.floor(Date.now() / 15000);
      const token = `SCB-${cardNumber}-${epochStep}`;
      const secureTurnstilePayload = JSON.stringify({
        app: 'SmartCard-BUS',
        cardId: cardToDisplay.id,
        cardNumber,
        otp: epochStep,
        timestamp: Date.now(),
        token,
      });

      const dataUrl = await QRCode.toDataURL(secureTurnstilePayload, {
        width: 320,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0B132B',
          light: '#FFFFFF',
        },
      });

      setCurrentToken(token);
      setQrDataUrl(dataUrl);
    } catch (err) {
      console.warn('[QRCodeModal] Falha ao gerar QR code:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (!isQrModalOpen || !cardToDisplay || cardToDisplay.isBlocked) {
      setSecondsLeft(15);
      return;
    }

    generateTurnstileQRCode();

    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          generateTurnstileQRCode();
          return 15;
        }
        return prev - 1;
      });
    }, 1000);

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.03,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();

    return () => {
      clearInterval(interval);
      loop.stop();
    };
  }, [isQrModalOpen, cardToDisplay?.id, cardToDisplay?.isBlocked]);

  if (!isQrModalOpen) return null;

  const handleConfirmEmbarque = () => {
    if (!cardToDisplay) {
      setQrModalOpen(false);
      setCurrentScreen('cards');
      return;
    }
    const result = validateBoarding(cardToDisplay.id);
    setQrModalOpen(false);
    if (!result.ok) {
      showNotification('Embarque Não Autorizado', result.error || 'Não foi possível validar o embarque.', 'error');
      return;
    }

    const fareText =
      result.fareCharged && result.fareCharged > 0
        ? `Tarifa debitada: R$ ${result.fareCharged.toFixed(2).replace('.', ',')}. Saldo atual: R$ ${(result.newBalance ?? 0).toFixed(2).replace('.', ',')}.`
        : 'Passagem validada com isenção tarifária.';

    showNotification(
      'Embarque Confirmado',
      result.autoRecharged
        ? `${fareText} Recarga automática disparada com sucesso!`
        : fareText,
      'success'
    );
  };

  return (
    <Modal
      visible={isQrModalOpen}
      transparent
      animationType="fade"
      onRequestClose={() => setQrModalOpen(false)}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <MaterialIcons name="qr-code-scanner" size={24} color={themeColors.primary} />
              </View>
              <View>
                <Text style={styles.modalTitle}>
                  {cardToDisplay?.isBlocked ? 'Passe Bloqueado' : 'Catraca QR'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {cardToDisplay?.isBlocked
                    ? 'Desbloqueie seu passe para liberar embarque'
                    : 'Apresente no validador do ônibus ou metrô'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setQrModalOpen(false)}
            >
              <MaterialIcons name="close" size={22} color={themeColors.onSurfaceVariant} />
            </TouchableOpacity>
          </View>

          {!cardToDisplay ? (
            <View style={{ alignItems: 'center', paddingVertical: 24, gap: 12 }}>
              <MaterialIcons name="credit-card-off" size={44} color={themeColors.outline} />
              <Text style={[styles.modalTitle, { textAlign: 'center' }]}>
                Nenhum passe cadastrado
              </Text>
              <Text style={[styles.modalSubtitle, { textAlign: 'center' }]}>
                Adicione um passe na sua carteira antes de gerar o QR Code da catraca.
              </Text>
              <InteractiveButton
                style={[styles.doneBtn, { width: '100%', marginTop: 8 }]}
                onPress={() => {
                  setQrModalOpen(false);
                  setCurrentScreen('cards');
                }}
              >
                <View style={styles.doneBtnContent}>
                  <MaterialIcons name="add-card" size={20} color="#ffffff" />
                  <Text style={styles.doneBtnText}>Ir para Meus Cartões</Text>
                </View>
              </InteractiveButton>
            </View>
          ) : (
            <>
              {/* Card Info Banner */}
              <LinearGradient
                colors={cardToDisplay.colors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.cardBanner}
              >
                <View style={styles.cardBannerRow}>
                  <View>
                    <Text style={styles.cardBannerTag}>{cardToDisplay.tag}</Text>
                    <Text style={styles.cardBannerTitle}>{cardToDisplay.title}</Text>
                  </View>
                  <View style={styles.nfcBadge}>
                    <MaterialIcons
                      name={cardToDisplay.isBlocked ? 'lock' : 'qr-code-2'}
                      size={15}
                      color="#ffffff"
                    />
                    <Text style={styles.nfcBadgeText}>
                      {cardToDisplay.isBlocked ? 'BLOQUEADO' : 'QR DINÂMICO'}
                    </Text>
                  </View>
                </View>
                <View style={styles.cardBannerRow}>
                  <Text style={styles.cardBannerNumber}>•••• {cardNumber}</Text>
                  <Text style={styles.cardBannerBalance}>
                    R$ {cardToDisplay.balance.toFixed(2).replace('.', ',')}
                  </Text>
                </View>
              </LinearGradient>

              {cardToDisplay.isBlocked ? (
                <View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
                  <MaterialIcons name="lock" size={48} color={themeColors.error} />
                  <Text style={[styles.modalTitle, { color: themeColors.error }]}>
                    Embarque Bloqueado
                  </Text>
                  <Text style={[styles.modalSubtitle, { textAlign: 'center' }]}>
                    Este passe está temporariamente bloqueado por segurança. Desbloqueie na aba Meus Cartões para gerar um novo QR Code.
                  </Text>
                  <InteractiveButton
                    style={[styles.doneBtn, { width: '100%', marginTop: 10 }]}
                    onPress={() => {
                      setQrModalOpen(false);
                      setCurrentScreen('cards');
                    }}
                  >
                    <View style={styles.doneBtnContent}>
                      <MaterialIcons name="lock-open" size={20} color="#ffffff" />
                      <Text style={styles.doneBtnText}>Gerenciar Cartões</Text>
                    </View>
                  </InteractiveButton>
                </View>
              ) : (
                <>
                  {/* Real Scannable QR Code Presentation Box */}
                  <View style={styles.qrContainer}>
                    <Animated.View style={[styles.qrBox, { transform: [{ scale: pulseAnim }] }]}>
                      {isGenerating || !qrDataUrl ? (
                        <View style={styles.loadingBox}>
                          <ActivityIndicator size="large" color="#003ec8" />
                          <Text style={[styles.loadingText, { color: '#334155' }]}>
                            Gerando QR Code...
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.qrImageWrapper}>
                          <Image
                            source={{ uri: qrDataUrl }}
                            style={styles.realQrImage}
                            resizeMode="contain"
                            accessibilityLabel="QR Code escaneável para embarque"
                          />
                          <View style={styles.brandCenterStamp}>
                            <MaterialIcons name="directions-bus" size={16} color="#ffffff" />
                          </View>
                        </View>
                      )}
                    </Animated.View>

                    {/* Anti-fraud rotating timer */}
                    <View style={styles.counterRow}>
                      <MaterialIcons name="security" size={16} color={themeColors.secondary} />
                      <Text style={styles.counterText}>
                        Atualiza em <Text style={styles.counterBold}>{secondsLeft}s</Text> (Token rotativo)
                      </Text>
                    </View>

                    <View style={styles.tokenBox}>
                      <Text style={styles.tokenText}>TOKEN: {currentToken || `SCB-${cardNumber}`}</Text>
                    </View>
                  </View>

                  {/* High Brightness Instruction */}
                  <View style={styles.instructionBox}>
                    <MaterialIcons name="brightness-high" size={20} color={themeColors.primary} />
                    <Text style={styles.instructionText}>
                      Aproxime o visor da lente ótica da catraca a 10cm de distância.
                    </Text>
                  </View>

                  {/* Actions */}
                  <InteractiveButton
                    style={styles.doneBtn}
                    onPress={handleConfirmEmbarque}
                  >
                    <View style={styles.doneBtnContent}>
                      <MaterialIcons name="check-circle" size={20} color="#ffffff" />
                      <Text style={styles.doneBtnText}>Confirmar Embarque</Text>
                    </View>
                  </InteractiveButton>
                </>
              )}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (themeColors: typeof Colors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(11, 19, 43, 0.85)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    container: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: themeColors.surfaceContainerLowest,
      borderRadius: 28,
      padding: 22,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.35,
      shadowRadius: 24,
      elevation: 12,
      borderWidth: 1,
      borderColor: themeColors.surfaceContainerHigh,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
    },
    iconCircle: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: themeColors.surfaceContainerHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: themeColors.onSurface,
      letterSpacing: -0.3,
    },
    modalSubtitle: {
      fontSize: 11,
      color: themeColors.onSurfaceVariant,
      marginTop: 2,
    },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: themeColors.surfaceContainerLow,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardBanner: {
      borderRadius: 18,
      padding: 14,
      marginBottom: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
      elevation: 4,
    },
    cardBannerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    cardBannerTag: {
      fontSize: 9,
      fontWeight: '800',
      color: 'rgba(255, 255, 255, 0.85)',
      letterSpacing: 1,
    },
    cardBannerTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: '#ffffff',
      marginTop: 2,
    },
    nfcBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'rgba(255, 255, 255, 0.2)',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 10,
    },
    nfcBadgeText: {
      fontSize: 9,
      fontWeight: '700',
      color: '#ffffff',
    },
    cardBannerNumber: {
      fontSize: 12,
      fontWeight: '700',
      color: 'rgba(255, 255, 255, 0.9)',
      letterSpacing: 2,
      marginTop: 8,
    },
    cardBannerBalance: {
      fontSize: 15,
      fontWeight: '900',
      color: '#ffffff',
      marginTop: 8,
    },
    qrContainer: {
      alignItems: 'center',
      backgroundColor: themeColors.surfaceContainerLow,
      borderRadius: 22,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: themeColors.surfaceContainerHigh,
    },
    qrBox: {
      width: 220,
      height: 220,
      backgroundColor: '#FFFFFF',
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 10,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 5,
    },
    qrImageWrapper: {
      width: '100%',
      height: '100%',
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
    },
    realQrImage: {
      width: '100%',
      height: '100%',
    },
    brandCenterStamp: {
      position: 'absolute',
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: themeColors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    loadingBox: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    loadingText: {
      fontSize: 11,
      color: themeColors.onSurfaceVariant,
      fontWeight: '600',
    },
    counterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 12,
    },
    counterText: {
      fontSize: 11,
      color: themeColors.onSurfaceVariant,
      fontWeight: '600',
    },
    counterBold: {
      color: themeColors.secondary,
      fontWeight: '800',
    },
    tokenBox: {
      backgroundColor: themeColors.surfaceContainerHighest,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 10,
      marginTop: 8,
    },
    tokenText: {
      fontSize: 10,
      fontWeight: '800',
      color: themeColors.primary,
      letterSpacing: 1,
    },
    instructionBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: themeColors.surfaceContainerLow,
      padding: 12,
      borderRadius: 14,
      marginBottom: 16,
    },
    instructionText: {
      fontSize: 11,
      color: themeColors.onSurfaceVariant,
      flex: 1,
      lineHeight: 16,
      fontWeight: '500',
    },
    doneBtn: {
      backgroundColor: themeColors.primaryContainer,
      height: 50,
      borderRadius: 16,
      shadowColor: themeColors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.25,
      shadowRadius: 8,
      elevation: 4,
      justifyContent: 'center',
    },
    doneBtnContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      height: '100%',
    },
    doneBtnText: {
      color: '#ffffff',
      fontSize: 15,
      fontWeight: '700',
    },
  });
