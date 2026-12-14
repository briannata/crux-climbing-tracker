/**
 * The app opens on logging, which is what Crux is for. The Gate redirects
 * anyone not signed in before this renders.
 */
import { Redirect } from 'expo-router';

export default function Index() {
  return <Redirect href="/session" />;
}
