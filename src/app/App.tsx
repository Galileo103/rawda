import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ActivityPlayer } from '../features/activities/ActivityPlayer'
import { DiscoverBoard } from '../features/discover/DiscoverBoard'
import { GameScreen } from '../features/games/GameScreen'
import { GamesHub, GardenScreen } from '../features/games/GamesHub'
import { HomeScreen } from '../features/home/HomeScreen'
import { MapScreen } from '../features/map/MapScreen'
import { ParentArea } from '../features/parent/ParentArea'
import { QuranScreen } from '../features/quran/QuranScreen'
import { SurahScreen } from '../features/quran/SurahScreen'
import { RememberScreen } from '../features/remember/RememberScreen'
import { HadithScreen } from '../features/school/HadithScreen'
import { RevisionScreen } from '../features/school/RevisionScreen'
import { RewardsScreen } from '../features/rewards/RewardsScreen'
import { LetterStories } from '../features/stories/LetterStories'
import { StoryLibrary } from '../features/stories/StoryLibrary'
import { StoryReader } from '../features/stories/StoryReader'
import { ColourScreen } from '../features/studio/ColourScreen'
import { ColourShelf } from '../features/studio/ColourShelf'
import { DrawScreen } from '../features/studio/DrawScreen'
import { GalleryScreen } from '../features/studio/GalleryScreen'
import { StudioScreen } from '../features/studio/StudioScreen'
import { StrokeGuide } from '../features/writing/StrokeGuide'
import { WritingRoom } from '../features/writing/WritingRoom'
import { WritingScreen } from '../features/writing/WritingScreen'
import { SetupWizard } from '../features/welcome/SetupWizard'
import { WelcomeScreen } from '../features/welcome/WelcomeScreen'
import { AppStateProvider } from './AppState'
import { ChildShell } from './ChildShell'
import { ErrorBoundary } from './ErrorBoundary'

// Hash routing works identically on the web, in an installed PWA, and inside the Android (Capacitor) WebView.
export function App() {
  return (
    <ErrorBoundary>
      <AppStateProvider>
        <HashRouter>
          <Routes>
            <Route path="/" element={<WelcomeScreen />} />
            <Route path="/setup" element={<SetupWizard />} />
            <Route element={<ChildShell />}>
              <Route path="/home" element={<HomeScreen />} />
              <Route path="/map/:areaId" element={<MapScreen />} />
              <Route path="/play/:activityId" element={<ActivityPlayer />} />
              <Route path="/discover/:activityId" element={<DiscoverBoard />} />
              <Route path="/stories" element={<StoryLibrary />} />
              <Route path="/stories/letters" element={<LetterStories />} />
              <Route path="/stories/:storyId" element={<StoryReader />} />
              <Route path="/studio" element={<StudioScreen />} />
              <Route path="/studio/gallery" element={<GalleryScreen />} />
              <Route path="/colour" element={<ColourShelf />} />
              <Route path="/colour/:pictureId" element={<ColourScreen />} />
              <Route path="/draw/:guideId" element={<DrawScreen />} />
              <Route path="/write" element={<WritingRoom />} />
              <Route path="/write/guide" element={<StrokeGuide />} />
              <Route path="/write/:entryId" element={<WritingScreen />} />
              <Route path="/rewards" element={<RewardsScreen />} />
              <Route path="/remember" element={<RememberScreen />} />
              <Route path="/revision" element={<RevisionScreen />} />
              <Route path="/revision/:mode" element={<RevisionScreen />} />
              <Route path="/hadith" element={<HadithScreen />} />
              <Route path="/quran" element={<QuranScreen />} />
              <Route path="/quran/:number" element={<SurahScreen />} />
              <Route path="/games" element={<GamesHub />} />
              <Route path="/games/:gameId" element={<GameScreen />} />
              <Route path="/garden" element={<GardenScreen />} />
            </Route>
            <Route path="/parent/*" element={<ParentArea />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </AppStateProvider>
    </ErrorBoundary>
  )
}
