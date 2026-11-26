import { Dialog, DialogContent, DialogTrigger } from "../../components/dialog";

export default function Page() {
  return (
    <main style={{ display: "grid" }}>
      {["below", "above", "last"].map((name) => (
        <section key={name} style={{ height: "200vh", order: name === "above" ? -1 : 0 }}>
          <Dialog name={name}>
            <DialogTrigger id={name}>{name}</DialogTrigger>
            <DialogContent id={`${name}-popup`}>{name}</DialogContent>
            <button type="button" id={`${name}-native`} popoverTarget={`${name}-popover`} />
            <p id={`${name}-popover`} popover="manual">
              native
            </p>
          </Dialog>
        </section>
      ))}
    </main>
  );
}
