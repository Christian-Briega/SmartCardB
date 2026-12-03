import React, { useState, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors, DarkColors } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { getFareForPassType } from '../utils/passTypes';
import {
  AssistantHistoryItem,
  AssistantWalletContext,
  sendMessageToAiAssistant,
} from '../services/aiAssistantService';

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  time: string;
  provider?: string;
  online?: boolean;
}

function getCurrentTimeLabel(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const LiveChatModal: React.FC = () => {
  const {
    isChatModalOpen,
    setChatModalOpen,
    isDarkMode,
    user,
    cards,
    selectedCard,
    transactions,
    autoRecharge,
    familyMembers,
    balanceLoanRequest,
    creditReserveRequest,
    currentScreen,
  } = useApp();

  const themeColors = isDarkMode ? DarkColors : Colors;
  const styles = createStyles(themeColors);

  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'online' | 'fallback'>('online');
  const scrollViewRef = useRef<any>(null);

  const firstName = user.name ? user.name.trim().split(' ')[0] : undefined;

  const initialWelcomeMessage = useMemo<ChatMessage>(
    () => ({
      id: 'welcome-1',
      sender: 'bot',
      text: `Olá${firstName ? `, ${firstName}` : ''}! Sou a IA do SmartCard BUS. Posso consultar o status dos seus passes, explicar tarifas, recargas Pix, Catraca QR, transferências e segurança da sua conta. Como posso ajudar?`,
      time: getCurrentTimeLabel(),
      online: true,
    }),
    [firstName]
  );

  const [messages, setMessages] = useState<ChatMessage[]>([initialWelcomeMessage]);

  if (!isChatModalOpen) return null;

  const buildWalletContext = (): AssistantWalletContext => ({
    firstName,
    currentScreen,
    cards: cards.map((card) => ({
      title: card.title,
      type: card.type,
      balance: card.balance,
      ridesCount: card.ridesCount,
      fare: getFareForPassType(card.type),
      isBlocked: card.isBlocked,
      isSelected: card.id === selectedCard?.id,
      validity: card.validity,
      remainingQuota: card.remainingQuota,
    })),
    autoRecharge: {
      enabled: autoRecharge.enabled,
      threshold: autoRecharge.threshold,
      rechargeAmount: autoRecharge.rechargeAmount,
    },
    familyMembersCount: familyMembers.length,
    hasActiveLoan: Boolean(balanceLoanRequest),
    activeLoanAmount: balanceLoanRequest?.amount,
    hasActiveReserve: Boolean(creditReserveRequest),
    activeReserveAmount: creditReserveRequest?.amount,
    recentTransactions: transactions.slice(0, 5).map((tx) => ({
      title: tx.title,
      type: tx.type,
      amount: tx.amount,
      date: tx.date,
    })),
  });

  const scrollToBottom = () => {
    setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 60);
  };

  const handleResetChat = () => {
    if (isLoading) return;
    setMessages([
      {
        ...initialWelcomeMessage,
        id: `welcome-${Date.now()}`,
        time: getCurrentTimeLabel(),
      },
    ]);
    setConnectionStatus('online');
  };

  const handleSend = async (textToSend?: string) => {
    const txt = (textToSend || inputText).trim();
    if (!txt || isLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: txt,
      time: getCurrentTimeLabel(),
    };

    const historyPayload: AssistantHistoryItem[] = messages
      .filter((m) => !m.id.startsWith('welcome-'))
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);
    scrollToBottom();

    try {
      const result = await sendMessageToAiAssistant(txt, historyPayload, buildWalletContext());
      setConnectionStatus(result.online ? 'online' : 'fallback');

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        text: result.reply,
        time: getCurrentTimeLabel(),
        provider: result.provider,
        online: result.online,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch {
      setConnectionStatus('fallback');
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-err-${Date.now()}`,
          sender: 'bot',
          text: 'Não consegui me conectar à IA online agora. Tente novamente em alguns segundos.',
          time: getCurrentTimeLabel(),
          online: false,
        },
      ]);
    } finally {
      setIsLoading(false);
      scrollToBottom();
    }
  };

  return (
    <Modal
      visible={isChatModalOpen}
      transparent
      animationType="slide"
      onRequestClose={() => setChatModalOpen(false)}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.botAvatar}>
                <MaterialIcons name="auto-awesome" size={21} color="#ffffff" />
              </View>
              <View>
                <Text style={styles.botName}>Assistente IA SmartCard BUS</Text>
                <View style={styles.onlineRow}>
                  <View
                    style={[
                      styles.onlineDot,
                      connectionStatus === 'fallback' && { backgroundColor: themeColors.tertiary },
                    ]}
                  />
                  <Text
                    style={[
                      styles.onlineText,
                      connectionStatus === 'fallback' && { color: themeColors.tertiary },
                    ]}
                  >
                    {isLoading
                      ? 'Consultando IA online...'
                      : connectionStatus === 'online'
                        ? 'IA Online • Contexto da Carteira Ativo'
                        : 'Modo Contingência Local'}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.headerActions}>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={handleResetChat}
                accessibilityLabel="Limpar conversa"
              >
                <MaterialIcons name="refresh" size={20} color={themeColors.onSurfaceVariant} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setChatModalOpen(false)}
                accessibilityLabel="Fechar assistente"
              >
                <MaterialIcons name="close" size={22} color={themeColors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Quick topic pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.quickPillsScroll}
            contentContainerStyle={styles.quickPillsRow}
          >
            <TouchableOpacity
              style={styles.quickPill}
              disabled={isLoading}
              onPress={() => handleSend('Qual é meu saldo atual e quantas viagens consigo fazer?')}
            >
              <Text style={styles.quickPillText}>Meu saldo e viagens</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickPill}
              disabled={isLoading}
              onPress={() => handleSend('Como faço uma recarga via Pix no SmartCard BUS?')}
            >
              <Text style={styles.quickPillText}>Recarga Pix</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickPill}
              disabled={isLoading}
              onPress={() => handleSend('Como usar a Catraca QR para embarcar?')}
            >
              <Text style={styles.quickPillText}>Catraca QR</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickPill}
              disabled={isLoading}
              onPress={() => handleSend('Como funciona a meia-tarifa e renovação do Passe Estudante?')}
            >
              <Text style={styles.quickPillText}>Passe Estudante</Text>
            </TouchableOpacity>
          </ScrollView>

          {/* Messages list */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.messagesList}
            showsVerticalScrollIndicator={false}
          >
            {messages.map((m) => (
              <View
                key={m.id}
                style={[
                  styles.msgBubble,
                  m.sender === 'user' ? styles.userBubble : styles.botBubble,
                ]}
              >
                <Text
                  style={[
                    styles.msgText,
                    m.sender === 'user' ? styles.userText : styles.botText,
                  ]}
                >
                  {m.text}
                </Text>
                <Text
                  style={[
                    styles.msgTime,
                    m.sender === 'user' ? styles.userTime : styles.botTime,
                  ]}
                >
                  {m.sender === 'bot' && m.provider && m.online ? `IA • ${m.time}` : m.time}
                </Text>
              </View>
            ))}

            {isLoading && (
              <View style={[styles.msgBubble, styles.botBubble, styles.typingBubble]}>
                <ActivityIndicator size="small" color={themeColors.primary} />
                <Text style={styles.typingText}>Pensando na melhor resposta...</Text>
              </View>
            )}
          </ScrollView>

          {/* Input field */}
          <View style={styles.inputBar}>
            <TextInput
              style={[styles.textInput, { outlineStyle: 'none' } as any]}
              value={inputText}
              onChangeText={setInputText}
              editable={!isLoading}
              placeholder="Pergunte qualquer coisa sobre o SmartCard BUS..."
              placeholderTextColor={themeColors.outline}
              onSubmitEditing={() => handleSend()}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (isLoading || !inputText.trim()) && { opacity: 0.5 }]}
              disabled={isLoading || !inputText.trim()}
              onPress={() => handleSend()}
              accessibilityLabel="Enviar mensagem"
            >
              <MaterialIcons name="send" size={18} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (themeColors: typeof Colors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(11, 15, 23, 0.72)',
      justifyContent: 'flex-end',
    },
    sheet: {
      height: '84%',
      maxWidth: 680,
      width: '100%',
      alignSelf: 'center',
      backgroundColor: themeColors.surfaceContainerLowest,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 16,
      display: 'flex',
      flexDirection: 'column',
      borderWidth: 1,
      borderColor: themeColors.surfaceContainerHigh,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: themeColors.surfaceContainerHigh,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    botAvatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: themeColors.primaryContainer,
      alignItems: 'center',
      justifyContent: 'center',
    },
    botName: {
      fontSize: 14,
      fontWeight: '700',
      color: themeColors.onSurface,
    },
    onlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    onlineDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: themeColors.secondary,
    },
    onlineText: {
      fontSize: 10.5,
      color: themeColors.secondary,
      fontWeight: '600',
    },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: themeColors.surfaceContainerLow,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickPillsScroll: {
      flexGrow: 0,
      maxHeight: 48,
    },
    quickPillsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
    },
    quickPill: {
      backgroundColor: themeColors.primaryFixed,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: themeColors.outlineVariant,
    },
    quickPillText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: themeColors.onPrimaryFixed,
    },
    messagesList: {
      flex: 1,
      paddingVertical: 8,
    },
    msgBubble: {
      maxWidth: '84%',
      padding: 12,
      borderRadius: 16,
      marginBottom: 10,
    },
    userBubble: {
      alignSelf: 'flex-end',
      backgroundColor: themeColors.primaryContainer,
      borderBottomRightRadius: 4,
    },
    botBubble: {
      alignSelf: 'flex-start',
      backgroundColor: themeColors.surfaceContainerLow,
      borderBottomLeftRadius: 4,
      borderWidth: 1,
      borderColor: themeColors.surfaceContainerHigh,
    },
    typingBubble: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
    },
    typingText: {
      fontSize: 12,
      color: themeColors.onSurfaceVariant,
      fontStyle: 'italic',
    },
    msgText: {
      fontSize: 13.5,
      lineHeight: 19,
    },
    userText: {
      color: '#ffffff',
    },
    botText: {
      color: themeColors.onSurface,
    },
    msgTime: {
      fontSize: 9.5,
      marginTop: 5,
      alignSelf: 'flex-end',
    },
    userTime: {
      color: 'rgba(255, 255, 255, 0.75)',
    },
    botTime: {
      color: themeColors.outline,
    },
    inputBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: themeColors.surfaceContainerLow,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: themeColors.outlineVariant,
      paddingHorizontal: 12,
      height: 48,
      gap: 8,
      marginTop: 8,
    },
    textInput: {
      flex: 1,
      fontSize: 13.5,
      color: themeColors.onSurface,
    },
    sendBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: themeColors.primaryContainer,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
