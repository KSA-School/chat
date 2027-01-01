import {Component, type ErrorInfo, type ReactNode} from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'অজানা একটি সমস্যা হয়েছে।',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'চ্যাট লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
      if (this.state.message.includes('Quota exceeded')) {
        friendly = 'আজকের ফায়ারবেস কোটা পূর্ণ হয়ে গেছে। আগামীকাল আবার চেষ্টা করুন।';
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'ফায়ারবেস ডেটাবেসে প্রবেশের অনুমতি পাওয়া যায়নি। আবার সাইন ইন করুন।';
      }

      return (
        <div className="h-[100dvh] w-full wa-wallpaper flex items-center justify-center p-6">
          <div className="w-full max-w-[380px] bg-white rounded-[12px] p-6 text-center shadow-[0_2px_12px_rgba(11,20,26,0.14)]">
            <h1 className="text-[19px] font-bold text-[#111B21] mb-2">
              সমস্যা হয়েছে
            </h1>
            <p className="text-[14.5px] leading-[21px] text-[#54656F] mb-5">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-full bg-[#008069] hover:bg-[#006B58] text-white text-[14.5px] transition-colors cursor-pointer"
            >
              পুনরায় লোড করুন
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
