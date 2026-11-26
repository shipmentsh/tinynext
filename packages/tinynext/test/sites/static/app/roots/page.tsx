import { Dot, Hidden, Later, Order, Pair, Switch } from "../../components/roots";

export default function Page() {
  return (
    <main>
      <h1>Roots</h1>
      <Later />
      <span id="after">After</span>
      <Switch />
      <Hidden />
      <div id="pairs">
        <Pair name="a" />
        <Pair name="b" />
      </div>
      <svg viewBox="0 0 10 10">
        <Dot />
      </svg>
      <div id="order">
        <Order />
      </div>
    </main>
  );
}
