'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useRef } from 'react';
import { Hub } from 'aws-amplify/utils';
import { getCurrentUser, fetchUserAttributes, fetchAuthSession } from 'aws-amplify/auth';
import { signOutUser } from '@/lib/signOutUser';

interface NavItem {
  label:    string;
  href?:    string;
  external?: boolean;
  children?: NavItem[];
}

const utilityLeft: NavItem[] = [
  { label: 'HPC', href: 'https://www.hydrocarbonpublishing.com/', external: true },
  { label: 'OPC', href: '/' },
];

const utilityRight: NavItem[] = [
  { label: 'About Us', href: '/about'   },
  { label: 'Contact',  href: '/contact' },
];

const primaryNav: NavItem[] = [
  { label: 'Home',        href: '/'            },
  { label: 'News',        href: '/news'        },
  { label: 'Videos',      href: '/videos'      },
  { label: 'White Papers',href: '/whitepapers' },
  { label: 'Resources',   href: '/resources'   },
  { label: 'Events',      href: '/events'      },
  { label: 'Conference',  href: '/conference'  },
];

export default function Header() {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuOpen, setMenuOpen]         = useState(false);   // phone/tablet menu
  const [userInfo, setUserInfo]         = useState<{ name?: string; email?: string; role?: string } | null>(null);
  const [isLoggedIn, setIsLoggedIn]     = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const router      = useRouter();
  const pathname    = usePathname();

  // Close the phone menu whenever the page changes.
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  useEffect(() => {
    const checkUser = async () => {
      try {
        await getCurrentUser();
        const attrs   = await fetchUserAttributes();
        const session = await fetchAuthSession();
        const groups  = session.tokens?.accessToken?.payload['cognito:groups'] as string[] ?? [];
        setUserInfo({
          name:  attrs.name || attrs.given_name || attrs.email?.split('@')[0],
          email: attrs.email,
          role:  groups.includes('ADMINS') ? 'ADMINS' : undefined,
        });
        setIsLoggedIn(true);
      } catch {
        setIsLoggedIn(false);
        setUserInfo(null);
      }
    };

    checkUser();

    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'signedIn')  { setIsLoggedIn(true);  checkUser(); }
      if (payload.event === 'signedOut') { setIsLoggedIn(false); setUserInfo(null); }
    });

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      unsubscribe();
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleSignOut = async () => {
    await signOutUser();
    router.replace('/login');
  };

  return (
    <header className="border-b border-black">

      {/* Utility bar */}
      <div className="bg-black text-white p-4 flex justify-between" role="navigation" aria-label="Utility">
        <ul className="flex flex-row gap-4 list-none text-sm">
          {utilityLeft.map(item => (
            <li key={item.label}>
              {item.external ? (
                <a href={item.href} target="_blank" rel="noopener noreferrer">{item.label}</a>
              ) : (
                <Link href={item.href!}>{item.label}</Link>
              )}
            </li>
          ))}
        </ul>
        <ul className="flex flex-row gap-4 list-none text-sm">
          {utilityRight.map(item => (
            <li key={item.label}>
              <Link href={item.href!}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </div>

      {/* Main bar. Below lg the links move into the menu button's panel. */}
      <div className="flex flex-row justify-between items-center lg:items-stretch">
        <div className="flex flex-row items-center min-w-0 pl-4 py-3 lg:p-0">

          <Link href="/" className="hidden min-[350px]:block max-sm:shrink-0 max-sm:mr-1.5">
            <img src="/opcdrop.png" alt="OPC logo" className="max-sm:w-8" />
          </Link>

          <div>
            <h1 className="text-lg max-sm:leading-tight sm:text-3xl lg:text-5xl font-bold text-gray-900 mb-1 lg:mb-4">Opportunity Crudes</h1>
            <p className="text-xs sm:text-sm lg:text-base">in Changing Times: <em className="font-bold text-blue-700">AI Advantaged</em></p>
            <p className="hidden sm:block text-xs lg:text-base italic text-gray-600 max-w-3xl mx-auto">
              Knowledge to Meet Crude Trilemma: Supply, Affordability & Low Carbon Intensity
            </p>
          </div>

          <ul className="hidden lg:flex flex-row items-center gap-4">
            {primaryNav.filter(item => !item.children).map(item => (
              <li key={item.label}>
                <Link href={item.href || '#'}>{item.label}</Link>
              </li>
            ))}
          </ul>

        </div>

        {/* Auth area */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 p-2 sm:p-3 lg:p-4">
          {isLoggedIn ? (
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setDropdownOpen(prev => !prev)}
                className="flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg text-sm font-medium hover:bg-gray-50 transition"
              >
                <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-semibold flex items-center justify-center">
                  {userInfo?.name?.slice(0, 2).toUpperCase() || 'ME'}
                </span>
                <span className="hidden md:block">{userInfo?.name ?? 'Account'}</span>
                <svg className="w-3 h-3 opacity-60" viewBox="0 0 12 12" fill="none">
                  <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>

              {dropdownOpen && (
                <div className="absolute right-0 mt-1 w-48 bg-white border border-gray-200 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-100">
                    <p className="text-sm font-medium text-gray-900 truncate">{userInfo?.name}</p>
                    <p className="text-xs text-gray-500 truncate">{userInfo?.email}</p>
                  </div>

                  <Link href="/profile/edit" onClick={() => setDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 border-b border-gray-100">
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                      <circle cx="8" cy="5" r="3" stroke="currentColor" strokeWidth="1.4"/>
                      <path d="M2 14c0-3.3 2.7-6 6-6s6 2.7 6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                    </svg>
                    Update profile
                  </Link>

                  {userInfo?.role === 'ADMINS' && (
                    <Link href="/admin/pages" onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 border-b border-gray-100">
                      <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                        <rect x="2" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.4"/>
                        <rect x="9" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.4"/>
                        <rect x="2" y="9" width="5" height="5" stroke="currentColor" strokeWidth="1.4"/>
                        <rect x="9" y="9" width="5" height="5" stroke="currentColor" strokeWidth="1.4"/>
                      </svg>
                      Dashboard
                    </Link>
                  )}

                  <button onClick={() => { setDropdownOpen(false); handleSignOut(); }}
                    className="flex items-center gap-2 w-full px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 text-left">
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                      <path d="M6 2H3a1 1 0 00-1 1v10a1 1 0 001 1h3M10 11l4-4-4-4M14 7H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-sm whitespace-nowrap lg:whitespace-normal">
              <Link href="/login" className="text-blue-600 font-semibold hover:underline">Sign In</Link>
              <Link href="/register" className="px-3 py-1.5 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 hover:no-underline">
                Register
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen(prev => !prev)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="lg:hidden flex items-center justify-center w-11 h-11 rounded text-gray-900 hover:bg-gray-100"
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d={menuOpen ? 'M6 6l12 12M18 6L6 18' : 'M4 6h16M4 12h16M4 18h16'} />
            </svg>
          </button>
        </div>
      </div>

      {/* Phone/tablet menu */}
      {menuOpen && (
        <nav id="mobile-menu" aria-label="Main" className="lg:hidden border-t border-gray-200 bg-white">
          <ul className="list-none">
            {primaryNav.filter(item => !item.children).map(item => (
              <li key={item.label} className="border-b border-gray-100">
                <Link href={item.href || '#'} onClick={() => setMenuOpen(false)}
                  className="block px-4 py-3 hover:bg-gray-50 hover:no-underline">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

    </header>
  );
}