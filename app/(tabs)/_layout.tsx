/**
 * The tab bar.
 *
 * Four places worth a permanent home: logging (the reason the app exists),
 * what other climbers are doing, your own numbers, and you. Everything else
 * is reached from inside one of them.
 */
import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/src/theme-context';

export default function TabsLayout() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: {
          backgroundColor: theme.bg,
          borderTopColor: theme.line,
          borderTopWidth: 1,
          // The default height leaves no room under the label, which clips
          // it outright where there is no home indicator to pad it out.
          // Tall enough for icon plus label, plus the home indicator where
          // there is one. Too short and the label is dropped silently.
          height: 68 + insets.bottom,
          paddingTop: 9,
          paddingBottom: insets.bottom + 11,
        },
        // The label sits in a flex column with the icon and gets shrunk to
        // a few pixels, then clipped by its own overflow:hidden. Pinning the
        // height and refusing to shrink is what actually holds it open.
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          lineHeight: 14,
          height: 14,
          flexShrink: 0,
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Climb',
          tabBarIcon: ({ color }) => (
            <Ionicons name="triangle-outline" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{
          title: 'Feed',
          tabBarIcon: ({ color }) => (
            <Ionicons name="people-outline" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarIcon: ({ color }) => (
            <Ionicons name="stats-chart-outline" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color }) => (
            <Ionicons name="person-outline" size={20} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
