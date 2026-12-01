import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Alert,
  Switch,
  TextInput,
  Modal,
  Platform
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useAuth } from '../../context/AuthContext';
import { userService } from '../../services/user.service';
import { Colors } from '../../constants/colors';
import { Config } from '../../constants/config';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false
    })
  });
}

const REMINDER_STORAGE_KEY = '@englishgo_study_reminder';

function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const hStr = h12 < 10 ? `0${h12}` : `${h12}`;
  const mStr = minute < 10 ? `0${minute}` : `${minute}`;
  return `${hStr}:${mStr} ${period}`;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { user, logout, refreshUser } = useAuth();
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [reminderHour, setReminderHour] = useState(20);
  const [reminderMinute, setReminderMinute] = useState(0);
  const [tempHour, setTempHour] = useState(20);
  const [tempMinute, setTempMinute] = useState(0);
  const [alarmModalVisible, setAlarmModalVisible] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [serverModalVisible, setServerModalVisible] = useState(false);

  // Edit Goal State
  const [goal, setGoal] = useState(user?.daily_goal_minutes?.toString() || '15');
  // Server IP state
  const [customIp, setCustomIp] = useState('');

  useEffect(() => {
    async function loadReminder() {
      try {
        const raw = await AsyncStorage.getItem(REMINDER_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          setNotificationsEnabled(Boolean(parsed.enabled));
          if (typeof parsed.hour === 'number') setReminderHour(parsed.hour);
          if (typeof parsed.minute === 'number') setReminderMinute(parsed.minute);
        }
      } catch {
        // ignore storage errors
      }
    }
    loadReminder();
  }, []);

  const scheduleDailyReminder = async (enabled: boolean, hour: number, minute: number) => {
    await AsyncStorage.setItem(
      REMINDER_STORAGE_KEY,
      JSON.stringify({ enabled, hour, minute })
    );

    if (Platform.OS === 'web') return;

    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      if (!enabled) return;

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        Alert.alert(
          'Permission Needed',
          'Please allow notifications in device settings to receive daily study alarms.'
        );
        return;
      }

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('study-reminder', {
          name: 'Daily Study Alarm',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default'
        });
      }

      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'EnglishGo Study Alarm',
          body: `Time for your ${user?.daily_goal_minutes || 15}-minute English practice! Keep your streak alive!`,
          sound: 'default'
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute
        }
      });
    } catch (err) {
      console.warn('Could not schedule notification:', err);
    }
  };

  const handleToggleReminder = async (value: boolean) => {
    setNotificationsEnabled(value);
    await scheduleDailyReminder(value, reminderHour, reminderMinute);
  };

  const openAlarmPicker = () => {
    setTempHour(reminderHour);
    setTempMinute(reminderMinute);
    setAlarmModalVisible(true);
  };

  const handleSaveAlarm = async () => {
    setReminderHour(tempHour);
    setReminderMinute(tempMinute);
    setNotificationsEnabled(true);
    setAlarmModalVisible(false);
    await scheduleDailyReminder(true, tempHour, tempMinute);
    Alert.alert('Study Alarm Set', `Daily reminder scheduled for ${formatTime12h(tempHour, tempMinute)}.`);
  };

  const adjustHour = (delta: number) => {
    setTempHour((prev) => (prev + delta + 24) % 24);
  };

  const adjustMinute = (delta: number) => {
    setTempMinute((prev) => (prev + delta + 60) % 60);
  };

  const handleUpdateGoal = async () => {
    try {
      const minutes = parseInt(goal, 10);
      if (isNaN(minutes) || minutes < 5) {
        Alert.alert('Invalid Goal', 'Please enter a target of at least 5 minutes.');
        return;
      }
      await userService.updateProfile({ daily_goal_minutes: minutes });
      await refreshUser();
      setModalVisible(false);
      Alert.alert('Success', 'Daily learning goal updated!');
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  };

  const handleSaveServerIp = async () => {
    if (!customIp) return;
    await AsyncStorage.setItem('@englishgo_api_url', customIp.trim());
    setServerModalVisible(false);
    Alert.alert('Server Configured', `API URL updated to: ${customIp.trim()}`);
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login');
        }
      }
    ]);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Profile & Settings</Text>
      </View>

      {/* User Info Card */}
      <View style={styles.userCard}>
        <Image
          source={{
            uri:
              user?.avatar_url ||
              'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80'
          }}
          style={styles.avatar}
        />
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{user?.full_name || 'Nguyen Van A'}</Text>
          <Text style={styles.userEmail}>{user?.email || 'student@englishgo.edu.vn'}</Text>
          <View style={styles.roleBadge}>
            <Ionicons name="school" size={12} color={Colors.primary} />
            <Text style={styles.roleText}>Student Learner</Text>
          </View>
        </View>
      </View>

      {/* Learning Preferences */}
      <Text style={styles.sectionHeader}>LEARNING PREFERENCES</Text>
      <View style={styles.menuGroup}>
        <TouchableOpacity style={styles.menuItem} onPress={() => setModalVisible(true)}>
          <View style={[styles.menuIcon, { backgroundColor: '#EEF2FF' }]}>
            <Ionicons name="timer-outline" size={20} color={Colors.primary} />
          </View>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>Daily Study Goal</Text>
            <Text style={styles.menuSubtitle}>{user?.daily_goal_minutes || 15} minutes / day</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <View style={styles.menuItem}>
          <TouchableOpacity
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
            onPress={openAlarmPicker}
          >
            <View style={[styles.menuIcon, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="alarm-outline" size={20} color="#D97706" />
            </View>
            <View style={styles.menuBody}>
              <Text style={styles.menuTitle}>Study Reminder Alarm</Text>
              <Text style={styles.menuSubtitle}>
                {notificationsEnabled
                  ? `Notify daily at ${formatTime12h(reminderHour, reminderMinute)}`
                  : `Paused (${formatTime12h(reminderHour, reminderMinute)})`}
              </Text>
            </View>
          </TouchableOpacity>
          <Switch
            value={notificationsEnabled}
            onValueChange={handleToggleReminder}
            trackColor={{ false: Colors.border, true: Colors.primary }}
          />
        </View>
      </View>

      {/* Technical & Defense Settings */}
      <Text style={styles.sectionHeader}>TECHNICAL & DEMO SETTINGS</Text>
      <View style={styles.menuGroup}>
        <TouchableOpacity style={styles.menuItem} onPress={() => setServerModalVisible(true)}>
          <View style={[styles.menuIcon, { backgroundColor: '#ECFDF5' }]}>
            <Ionicons name="server-outline" size={20} color="#059669" />
          </View>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>Backend Server Connection</Text>
            <Text style={styles.menuSubtitle}>Configure IP for Real Device Demo</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <View style={styles.menuItem}>
          <View style={[styles.menuIcon, { backgroundColor: '#F1F5F9' }]}>
            <Ionicons name="information-circle-outline" size={20} color={Colors.textSecondary} />
          </View>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>App Version</Text>
            <Text style={styles.menuSubtitle}>EnglishGo v{Config.version} (Mobile Final Project)</Text>
          </View>
        </View>
      </View>

      {/* Logout Button */}
      <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={20} color={Colors.error} />
        <Text style={styles.logoutText}>Sign Out</Text>
      </TouchableOpacity>

      {/* Modal: Edit Goal */}
      <Modal visible={modalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Set Daily Study Goal</Text>
            <Text style={styles.modalDesc}>How many minutes do you want to practice each day?</Text>

            <TextInput
              style={styles.modalInput}
              keyboardType="number-pad"
              value={goal}
              onChangeText={setGoal}
              placeholder="e.g. 20"
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalSaveBtn]}
                onPress={handleUpdateGoal}
              >
                <Text style={styles.modalSaveText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Study Reminder Alarm Picker */}
      <Modal visible={alarmModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <View style={styles.alarmHeader}>
              <Ionicons name="alarm" size={24} color={Colors.primary} />
              <Text style={[styles.modalTitle, { marginBottom: 0, marginLeft: 8 }]}>
                Set Study Alarm
              </Text>
            </View>
            <Text style={styles.modalDesc}>
              Choose what time EnglishGo should remind you to practice every day.
            </Text>

            {/* Digital Alarm Clock Picker */}
            <View style={styles.clockPickerRow}>
              <View style={styles.clockColumn}>
                <TouchableOpacity style={styles.clockStepBtn} onPress={() => adjustHour(1)}>
                  <Ionicons name="chevron-up" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <View style={styles.clockDigitBox}>
                  <Text style={styles.clockDigit}>
                    {tempHour < 10 ? `0${tempHour}` : `${tempHour}`}
                  </Text>
                  <Text style={styles.clockUnit}>HOUR</Text>
                </View>
                <TouchableOpacity style={styles.clockStepBtn} onPress={() => adjustHour(-1)}>
                  <Ionicons name="chevron-down" size={24} color={Colors.primary} />
                </TouchableOpacity>
              </View>

              <Text style={styles.clockColon}>:</Text>

              <View style={styles.clockColumn}>
                <TouchableOpacity style={styles.clockStepBtn} onPress={() => adjustMinute(5)}>
                  <Ionicons name="chevron-up" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <View style={styles.clockDigitBox}>
                  <Text style={styles.clockDigit}>
                    {tempMinute < 10 ? `0${tempMinute}` : `${tempMinute}`}
                  </Text>
                  <Text style={styles.clockUnit}>MIN</Text>
                </View>
                <TouchableOpacity style={styles.clockStepBtn} onPress={() => adjustMinute(-5)}>
                  <Ionicons name="chevron-down" size={24} color={Colors.primary} />
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.alarmPreviewText}>
              Alarm time: {formatTime12h(tempHour, tempMinute)}
            </Text>

            {/* Quick Presets */}
            <View style={styles.presetRow}>
              {[
                { label: '7:00 AM', h: 7, m: 0 },
                { label: '12:30 PM', h: 12, m: 30 },
                { label: '8:00 PM', h: 20, m: 0 },
                { label: '9:30 PM', h: 21, m: 30 }
              ].map((p) => (
                <TouchableOpacity
                  key={p.label}
                  style={[
                    styles.presetChip,
                    tempHour === p.h && tempMinute === p.m && styles.presetChipActive
                  ]}
                  onPress={() => {
                    setTempHour(p.h);
                    setTempMinute(p.m);
                  }}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      tempHour === p.h && tempMinute === p.m && styles.presetChipTextActive
                    ]}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setAlarmModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalSaveBtn]}
                onPress={handleSaveAlarm}
              >
                <Text style={styles.modalSaveText}>Set Alarm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Server IP */}
      <Modal visible={serverModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Configure API Server</Text>
            <Text style={styles.modalDesc}>
              Enter your computer's local IP address (e.g. http://192.168.1.100:5000/api)
            </Text>

            <TextInput
              style={styles.modalInput}
              value={customIp}
              onChangeText={setCustomIp}
              placeholder="http://192.168.x.x:5000/api"
              autoCapitalize="none"
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setServerModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalSaveBtn]}
                onPress={handleSaveServerIp}
              >
                <Text style={styles.modalSaveText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 54,
    paddingBottom: 40
  },
  header: {
    marginBottom: 20
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.text
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginRight: 16
  },
  userInfo: {
    flex: 1
  },
  userName: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text
  },
  userEmail: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 2
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 6
  },
  roleText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
    marginLeft: 4
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textMuted,
    marginBottom: 10,
    marginLeft: 4,
    letterSpacing: 0.5
  },
  menuGroup: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    paddingHorizontal: 16,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14
  },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14
  },
  menuBody: {
    flex: 1
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text
  },
  menuSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.errorLight,
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 10
  },
  logoutText: {
    color: Colors.error,
    fontWeight: '700',
    fontSize: 15,
    marginLeft: 8
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  modalBox: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 24
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 6
  },
  modalDesc: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginBottom: 16,
    lineHeight: 18
  },
  modalInput: {
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
    color: Colors.text,
    marginBottom: 20
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end'
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    marginLeft: 10
  },
  modalCancelBtn: {
    backgroundColor: Colors.surfaceAlt
  },
  modalCancelText: {
    color: Colors.textSecondary,
    fontWeight: '600'
  },
  modalSaveBtn: {
    backgroundColor: Colors.primary
  },
  modalSaveText: {
    color: Colors.white,
    fontWeight: '700'
  },
  alarmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6
  },
  clockPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
    gap: 12
  },
  clockColumn: {
    alignItems: 'center'
  },
  clockStepBtn: {
    paddingVertical: 6,
    paddingHorizontal: 20
  },
  clockDigitBox: {
    backgroundColor: Colors.primaryLight,
    borderRadius: 16,
    width: 84,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#C7D2FE'
  },
  clockDigit: {
    fontSize: 34,
    fontWeight: '800',
    color: Colors.primaryDark
  },
  clockUnit: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 2
  },
  clockColon: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
    paddingBottom: 8
  },
  alarmPreviewText: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primary,
    marginBottom: 12
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 20
  },
  presetChip: {
    backgroundColor: Colors.surfaceAlt,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10
  },
  presetChipActive: {
    backgroundColor: Colors.primary
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary
  },
  presetChipTextActive: {
    color: Colors.white
  }
});

