import { CompareScreen } from "./features/compare/CompareScreen";
import { matchRoute } from "./lib/routes";
import { useUrlRoute } from "./lib/useUrlRoute";

export default function App() {
  const { path, navigate } = useUrlRoute();
  const route = matchRoute(path);

  return <CompareScreen route={route} navigate={navigate} />;
}
