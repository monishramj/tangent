import {
  AbacusIcon, AiChipIcon, Atom01Icon, BookOpen01Icon, Calculator01Icon,
  ChartBarLineIcon, ChartLineData01Icon, CodeIcon, Coins01Icon, ComputerIcon, DnaIcon,
  Globe02Icon, GraduationScrollIcon, Idea01Icon, LanguageSkillIcon, Legal01Icon, LibraryIcon,
  MicroscopeIcon, MusicNote01Icon, Notebook01Icon, PaintBoardIcon, PuzzleIcon, QuillWrite01Icon, TestTube01Icon,
} from '@hugeicons/core-free-icons';
import { courseOf, type Library, type LibraryFolder } from '@/storage/library';

export const courseIcons = {
  Book: BookOpen01Icon, Notebook: Notebook01Icon, Library: LibraryIcon, Diploma: GraduationScrollIcon,
  Calculator: Calculator01Icon, Abacus: AbacusIcon, Bars: ChartBarLineIcon, Graph: ChartLineData01Icon,
  Atom: Atom01Icon, 'Test tube': TestTube01Icon, Microscope: MicroscopeIcon, DNA: DnaIcon,
  Computer: ComputerIcon, Code: CodeIcon, Chip: AiChipIcon, Globe: Globe02Icon,
  Coins: Coins01Icon, Law: Legal01Icon, Writing: QuillWrite01Icon, Languages: LanguageSkillIcon,
  Art: PaintBoardIcon, Music: MusicNote01Icon, Idea: Idea01Icon, Puzzle: PuzzleIcon,
};
export type CourseIconId = keyof typeof courseIcons | 'emoji';
export function courseIconOptions(course: Pick<LibraryFolder, 'emoji'>): CourseIconId[] {
  const ids = Object.keys(courseIcons) as CourseIconId[];
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(course.emoji ?? '') ? [...ids, 'emoji'] : ids;
}

export const pinnedFirst = (a: Pick<LibraryFolder, 'pinned'>, b: Pick<LibraryFolder, 'pinned'>) => Number(!!b.pinned) - Number(!!a.pinned);
export const hiddenCourses = (library: Library) => library.folders.filter(f => !f.parentId && f.hidden);

export function hiddenSourcePaths(library: Library) {
  return new Set(library.sources.filter(s => courseOf(library, s.folderId)?.hidden).map(s => s.pdfPath));
}

/** Pass Home's serialized library writer so edits share a queue with uploads and other changes. */
export function courseActions(update: (change: (library: Library) => Library) => Promise<void>) {
  const edit = (id: string, change: (course: LibraryFolder) => LibraryFolder) =>
    update(library => ({ ...library, folders: library.folders.map(f => f.id === id && !f.parentId ? change(f) : f) }));
  return {
    rename(id: string, name: string, icon?: CourseIconId | null) {
      return edit(id, course => {
        if (!name.trim()) throw new Error('Give the course a name.');
        if (icon && !courseIconOptions(course).includes(icon)) throw new Error('Choose a course icon.');
        return { ...course, name: name.trim(), icon: icon === null ? undefined : icon ?? course.icon };
      });
    },
    setPinned: (id: string, pinned: boolean) => edit(id, course => ({ ...course, pinned })),
    setHidden: (id: string, hidden: boolean) => edit(id, course => ({ ...course, hidden })),
  };
}
