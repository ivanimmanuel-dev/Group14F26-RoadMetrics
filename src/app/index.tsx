
import { ScreenSafeArea } from '@/components/screen-safe-area';
import * as Location from 'expo-location';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export default function HomeScreen() {
  const [startTime, setStartTime] = useState<number | null>(null);
  const [lastTrip, setLastTrip] = useState<{
    start: number;
    end: number;
  } | null>(null);

  const locationSubscription = useRef<Location.LocationSubscription | null>(null);

  const [locationReadings, setLocationReadings] = useState<
    Location.LocationObject[]
  >([]);
  
  const isDriving = startTime !== null;

  async function startTrip() {
    const { status } = await Location.requestForegroundPermissionsAsync();
  
    if (status !== 'granted') {
      alert('Location permission is required to record a trip.');
      return;
    }
  
    setLocationReadings([]);
    setLastTrip(null);
  
    const subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        timeInterval: 1000,
        distanceInterval: 5,
      },
      (location) => {
        setLocationReadings((previous) => [...previous, location]);
      }
    );
  
    locationSubscription.current = subscription;
    setStartTime(Date.now());
  }

  function endTrip() {
    if (startTime === null) return;
  
    // Stop collecting GPS readings
    locationSubscription.current?.remove();
    locationSubscription.current = null;
  
    setLastTrip({
      start: startTime,
      end: Date.now(),
    });
  
    setStartTime(null);
  }

  return (
    <ScreenSafeArea style={styles.container}>
      <Text style={styles.title}>RoadMetrics</Text>
      <Text style={styles.subtitle}>Smart Driving Tracker</Text>

      <Text style={styles.info}>
  GPS Readings: {locationReadings.length}
</Text>

      <View style={styles.card}>
        <Text style={styles.status}>
          {isDriving ? '🟢 Trip in Progress' : '⚪ No Active Trip'}
        </Text>

        {isDriving && (
          <Text style={styles.info}>
            Started at: {new Date(startTime).toLocaleTimeString()}
          </Text>
        )}
      </View>

      <Pressable
        style={[
          styles.button,
          styles.startButton,
          isDriving && styles.disabled,
        ]}
        onPress={startTrip}
        disabled={isDriving}
      >
        <Text style={styles.buttonText}>Start Trip</Text>
      </Pressable>

      <Pressable
        style={[
          styles.button,
          styles.stopButton,
          !isDriving && styles.disabled,
        ]}
        onPress={endTrip}
        disabled={!isDriving}
      >
        <Text style={styles.buttonText}>End Trip</Text>
      </Pressable>

      {lastTrip !== null && (
        <View style={styles.card}>
          <Text style={styles.summaryTitle}>Last Trip Summary</Text>
          <Text>
            Start: {new Date(lastTrip.start).toLocaleTimeString()}
          </Text>
          <Text>
            End: {new Date(lastTrip.end).toLocaleTimeString()}
          </Text>
          <Text>
            Duration: {Math.round(
              (lastTrip.end - lastTrip.start) / 1000
            )} seconds
          </Text>
        </View>
      )}
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 34,
    fontWeight: 'bold',
    textAlign: 'center',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 16,
    textAlign: 'center',
    color: '#64748b',
    marginBottom: 35,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 24,
    marginBottom: 24,
    gap: 8,
  },
  status: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  info: {
    fontSize: 15,
    textAlign: 'center',
  },
  button: {
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  startButton: {
    backgroundColor: '#16a34a',
  },
  stopButton: {
    backgroundColor: '#dc2626',
  },
  disabled: {
    opacity: 0.4,
  },
  buttonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },
});
