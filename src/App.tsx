import React from 'react';
import {GameView} from './components/GameView';

interface AppErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<
  {children: React.ReactNode},
  AppErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false};
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return {hasError: true};
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-screen h-[100dvh] bg-[#050811] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-700 rounded-xl p-6 text-center flex flex-col gap-4">
            <h1 className="text-lg font-bold text-white">
              描画エラーが発生しました
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              画面を復帰してください。再発する場合は再読み込みをお試しください。
            </p>
            <button
              type="button"
              onClick={() => this.setState({hasError: false})}
              className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-mono font-bold text-sm cursor-pointer"
            >
              画面を復帰する
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <GameView />
    </AppErrorBoundary>
  );
}
