import light from '../assets/brand/ark-icona-media-chiara.svg';
import dark from '../assets/brand/ark-icona-media-scura.svg';

/** The Ark mark at 40px. This drawing is made for 32 to 47px; CSS shows the one that fits the app's theme (data-theme). */
export const Logo = () => (
  <>
    <img src={light} alt="Ark" draggable={false} className="hidden size-5 in-data-[theme=light]:block" />
    <img src={dark} alt="Ark" draggable={false} className="size-5 in-data-[theme=light]:hidden" />
  </>
);
