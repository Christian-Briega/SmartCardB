import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors, DarkColors } from '../theme/colors';
import { useApp } from '../context/AppContext';

export const AppNotificationModal: React.FC = () => {
  const { notification, closeNotification, isDarkMode } = useApp();
  const themeColors = isDarkMode ? DarkColors : Colors;

  if (!notification) return null;

  const isError = notification.type === 'error';
  const isSuccess = notification.type === 'success';
  const isWarning = notification.type === 'warning';

  const backgroundColor = isError
    ? themeColors.errorContainer
    : isSuccess
      ? themeColors.secondaryContainer
      : isWarning
        ? themeColors.tertiaryContainer
        : themeColors.surfaceContainerLowest;

  const borderColor = isError
    ? themeColors.error
    : isSuccess
      ? themeColors.secondary
      : isWarning
        ? themeColors.tertiary
        : themeColors.primary;

  const titleColor = isError
    ? themeColors.onErrorContainer
    : isSuccess
      ? themeColors.onSecondaryContainer
      : isWarning
        ? themeColors.onTertiaryContainer
        : themeColors.primary;

  const messageColor = isError
    ? themeColors.onErrorContainer
    : isSuccess
      ? themeColors.onSecondaryContainer
      : isWarning
        ? themeColors.onTertiaryContainer
        : themeColors.onSurface;

  const buttonBg = isError
    ? themeColors.error
    : isSuccess
      ? themeColors.secondary
      : isWarning
        ? themeColors.tertiary
        : themeColors.primaryContainer;

  const buttonTextColor = isError
    ? themeColors.onError
    : isSuccess
      ? themeColors.onSecondary
      : isWarning
        ? themeColors.onTertiary
        : themeColors.onPrimary;

  const icon = isError
    ? 'error-outline'
    : isSuccess
      ? 'check-circle'
      : isWarning
        ? 'warning-amber'
        : 'info-outline';

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={closeNotification}
    >
      <View style={styles.overlay}>
        <View style={[styles.box, { backgroundColor, borderColor }]}>
          <View style={styles.header}>
            <MaterialIcons name={icon} size={24} color={titleColor} />
            <Text style={[styles.title, { color: titleColor }]}>{notification.title}</Text>
          </View>
          <Text style={[styles.message, { color: messageColor }]}>
            {notification.message}
          </Text>
          <TouchableOpacity
            style={[styles.button, { backgroundColor: buttonBg }]}
            onPress={closeNotification}
            activeOpacity={0.85}
          >
            <Text style={[styles.buttonText, { color: buttonTextColor }]}>Entendi</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(11, 15, 23, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  box: {
    width: '100%',
    maxWidth: 380,
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  title: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  button: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
