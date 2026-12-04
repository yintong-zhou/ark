import { MotionRoot } from './motion';
import { Header } from './sections/Header';
import { Hero } from './sections/Hero';
import { ReadProgress } from './fx';
import { Statement } from './sections/Statement';
import { Film } from './sections/Film';
import { Creator } from './sections/Creator';
import { Teams } from './sections/Teams';
import { Usage } from './sections/Usage';
import { Control } from './sections/Control';
import { Tools } from './sections/Tools';
import { Install } from './sections/Install';
import { Footer } from './sections/Footer';

export function App() {
  return (
    <MotionRoot>
      <ReadProgress />
      <Header />
      <main>
        <Hero />
        <Statement />
        <Film />
        <Creator />
        <Teams />
        <Control />
        <Usage />
        <Tools />
        <Install />
      </main>
      <Footer />
    </MotionRoot>
  );
}
