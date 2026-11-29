import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from '../lib/supabase';
import { getPendingSurveys, syncPendingSurveys } from '../lib/offline';

export default function Dashboard() {
  const [name, setName] = useState('Panchayat');
  const [count, setCount] = useState(0);
  const [pending, setPending] = useState(0);
  const [connected, setConnected] = useState<boolean | null>(null);

  async function load() {
    const { data: session, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      console.error('Unable to verify the current mobile session:', sessionError);
      router.replace('/');
      return;
    }
    const user = session.session?.user;
    if (!user) {
      router.replace('/');
      return;
    }
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('panchayat_id')
      .eq('id', user.id)
      .single();
    if (profileError || !profile?.panchayat_id) {
      router.replace('/');
      return;
    }

    const { data: panchayat, error: panchayatError } = await supabase
      .from('panchayats')
      .select('name,is_active')
      .eq('id', profile.panchayat_id)
      .single();
    if (panchayatError) {
      console.error('Unable to load Panchayat details:', panchayatError);
      return;
    }
    if (!panchayat?.is_active) {
      await supabase.auth.signOut();
      router.replace('/');
      return;
    }
    if (panchayat) setName(panchayat.name);

    const { count: surveyCount, error: surveyError } = await supabase
      .from('surveys')
      .select('id', { count: 'exact', head: true })
      .eq('panchayat_id', profile.panchayat_id)
      .eq('sync_status', 'uploaded');
    if (surveyError) {
      console.error('Unable to load completed survey count:', surveyError);
      return;
    }
    setCount(surveyCount ?? 0);
    setPending((await getPendingSurveys(profile.panchayat_id)).length);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void load().catch((error) => {
        console.error('Unable to load the Panchayat dashboard:', error);
      });
    }, 0);
    const unsubscribe = NetInfo.addEventListener((state) => {
      setConnected(state.isConnected);
      if (state.isConnected) {
        void syncPendingSurveys().then(() => load()).catch((error) => {
          console.error('Unable to synchronize pending surveys:', error);
        });
      }
    });
    void syncPendingSurveys().then(() => load()).catch((error) => {
      console.error('Unable to synchronize pending surveys:', error);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  async function logout() {
    await supabase.auth.signOut();
    router.replace('/');
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#f4f7f5', padding: 22, paddingTop: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Text style={{ color: '#23704a', fontWeight: '700' }}>WELCOME</Text>
          <Text style={{ fontSize: 26, fontWeight: '800', color: '#17251d', marginTop: 4 }}>{name}</Text>
        </View>
        <Pressable onPress={logout} style={{ borderWidth: 1, borderColor: '#aebbb2', borderRadius: 8, padding: 10 }}>
          <Text style={{ color: '#405047', fontWeight: '700' }}>Logout</Text>
        </Pressable>
      </View>
      <View style={{ backgroundColor: 'white', borderRadius: 14, padding: 20, marginTop: 28, borderWidth: 1, borderColor: '#dde6df' }}>
        <Text style={{ color: '#66756b' }}>Completed surveys</Text>
        <Text style={{ fontSize: 44, fontWeight: '900', color: '#23704a', marginTop: 4 }}>{count}</Text>
        {pending > 0 && <Text style={{ color: '#9a6a12', marginTop: 8 }}>Pending local submissions: {pending}</Text>}
        <Text style={{ color: connected ? '#23704a' : '#b04a3c', marginTop: 8 }}>
          {connected === null ? 'Checking connection...' : connected ? 'Online' : 'Offline'}
        </Text>
      </View>
      <Pressable
        onPress={() => router.push('/survey')}
        style={{ backgroundColor: '#23704a', borderRadius: 12, padding: 18, alignItems: 'center', marginTop: 24 }}
      >
        <Text style={{ color: 'white', fontWeight: '800', fontSize: 17 }}>Start Survey</Text>
      </Pressable>
    </View>
  );
}
